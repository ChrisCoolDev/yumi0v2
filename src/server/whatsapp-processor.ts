import { eq } from 'drizzle-orm'
import { createDb, schema } from '@/db'
import { parseEnv } from '@/lib/env'
import { logger } from '@/lib/logger'
import type { BotReply } from './bot/client-fsm'
import { handleIncomingBotMessage } from './bot/handler'
import {
  markAsRead,
  sendButtonMessage,
  sendCtaUrlMessage,
  sendFlowMessage,
  sendListMessage,
  sendTextMessage,
  type WhatsAppCredentials,
} from './providers/whatsapp'
import type { WhatsAppQueueJob } from './queue-types'
import { resolveTenantByPhoneNumberId } from './whatsapp-tenant'

export async function sendBotReplies(params: {
  creds: WhatsAppCredentials
  to: string
  merchantId: string
  replies: BotReply[]
}): Promise<void> {
  const { creds, to, merchantId, replies } = params

  for (let i = 0; i < replies.length; i++) {
    const bubble = replies[i]
    if (typeof bubble === 'string') {
      await sendTextMessage(creds, to, bubble)
    } else if (bubble.type === 'buttons') {
      await sendButtonMessage(creds, to, bubble.body, bubble.buttons, bubble.footer)
    } else if (bubble.type === 'list') {
      await sendListMessage(
        creds,
        to,
        bubble.body,
        bubble.buttonText,
        bubble.sections,
        bubble.footer,
      )
    } else if (bubble.type === 'cta_url') {
      try {
        await sendCtaUrlMessage(creds, to, bubble)
      } catch (ctaErr) {
        logger.warn('WhatsApp cta_url send failed, falling back to interactive list', {
          merchantId,
          error: ctaErr instanceof Error ? ctaErr.message : String(ctaErr),
        })
        if (bubble.fallbackList) {
          await sendListMessage(
            creds,
            to,
            bubble.fallbackList.body,
            bubble.fallbackList.buttonText,
            bubble.fallbackList.sections,
            bubble.fallbackList.footer,
          )
        } else {
          throw ctaErr
        }
      }
    } else if (bubble.type === 'flow') {
      try {
        await sendFlowMessage(creds, to, bubble)
      } catch (flowErr) {
        logger.warn('WhatsApp Flow send failed, applying fallback', {
          merchantId,
          flowId: bubble.flowId,
          error: flowErr instanceof Error ? flowErr.message : String(flowErr),
        })
        if (bubble.fallbackCtaUrl) {
          try {
            await sendCtaUrlMessage(creds, to, bubble.fallbackCtaUrl)
            continue
          } catch (ctaFallbackErr) {
            logger.warn('Mini-App cta_url fallback failed, trying list', {
              merchantId,
              error:
                ctaFallbackErr instanceof Error
                  ? ctaFallbackErr.message
                  : String(ctaFallbackErr),
            })
          }
        }
        if (bubble.fallbackList) {
          await sendListMessage(
            creds,
            to,
            bubble.fallbackList.body,
            bubble.fallbackList.buttonText,
            bubble.fallbackList.sections,
            bubble.fallbackList.footer,
          )
        } else {
          throw flowErr
        }
      }
    }

    if (i < replies.length - 1) {
      await new Promise((r) => setTimeout(r, 150))
    }
  }
}

export async function processWhatsAppJob(
  job: WhatsAppQueueJob,
  envObj: Record<string, unknown>,
): Promise<void> {
  const appEnv = parseEnv(envObj)
  if (!appEnv.DATABASE_URL || !appEnv.APP_ENCRYPTION_KEY) {
    throw new Error('DATABASE_URL or APP_ENCRYPTION_KEY is missing in Worker runtime')
  }

  const db = createDb(appEnv.DATABASE_URL)

  try {
    const tenant = await resolveTenantByPhoneNumberId(
      db,
      job.phoneNumberId,
      appEnv.APP_ENCRYPTION_KEY,
    )

    if (!tenant) {
      await db
        .update(schema.webhookEvents)
        .set({
          status: 'rejected',
          errorMessage: `Unknown or inactive phone_number_id: ${job.phoneNumberId}`,
          processedAt: new Date(),
        })
        .where(eq(schema.webhookEvents.id, job.webhookEventId))
      return
    }

    const creds: WhatsAppCredentials = {
      phoneNumberId: tenant.whatsapp.phoneNumberId,
      accessToken: tenant.whatsapp.accessToken,
      apiVersion: appEnv.WHATSAPP_API_VERSION,
    }

    const markReadPromise = markAsRead(creds, job.message.messageId)

    const replies = await handleIncomingBotMessage({
      db,
      tenant,
      creds,
      message: job.message,
      appEnv,
      aiBinding: envObj.AI as Ai | undefined,
      paymentWorkflow: envObj.PAYMENT_WORKFLOW as Workflow | undefined,
    })

    await sendBotReplies({
      creds,
      to: job.message.from,
      merchantId: tenant.merchant.id,
      replies,
    })

    await Promise.all([
      markReadPromise,
      db
        .update(schema.webhookEvents)
        .set({
          status: 'processed',
          processedAt: new Date(),
        })
        .where(eq(schema.webhookEvents.id, job.webhookEventId)),
    ])
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error)
    logger.error('WhatsApp job failed', {
      webhookEventId: job.webhookEventId,
      merchantId: job.merchantId,
      messageId: job.message.messageId,
      error: errMsg,
    })

    await db
      .update(schema.webhookEvents)
      .set({
        status: 'failed',
        errorMessage: errMsg,
      })
      .where(eq(schema.webhookEvents.id, job.webhookEventId))

    throw error
  }
}
