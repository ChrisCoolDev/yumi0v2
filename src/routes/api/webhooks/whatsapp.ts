import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { and, eq, ne } from 'drizzle-orm'
import { createDb, schema } from '@/db'
import { parseEnv } from '@/lib/env'
import { logger } from '@/lib/logger'
import {
  parseWhatsAppWebhookPayload,
  verifyMetaWebhookSignature,
  verifyWebhookChallengeToken,
} from '@/server/providers/whatsapp'
import type { WhatsAppQueueJob } from '@/server/queue-types'

export const Route = createFileRoute('/api/webhooks/whatsapp')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const appEnv = parseEnv(env as unknown as Record<string, unknown>)
        const url = new URL(request.url)
        const mode = url.searchParams.get('hub.mode')
        const token = url.searchParams.get('hub.verify_token')
        const challenge = url.searchParams.get('hub.challenge') ?? ''

        const tokenValid = await verifyWebhookChallengeToken(token, appEnv.WHATSAPP_VERIFY_TOKEN)
        if (mode === 'subscribe' && tokenValid) {
          logger.info('WhatsApp webhook verified')
          return new Response(challenge, { status: 200 })
        }

        logger.warn('WhatsApp webhook verification failed')
        return new Response('Forbidden', { status: 403 })
      },

      POST: async ({ request }) => {
        const appEnv = parseEnv(env as unknown as Record<string, unknown>)
        const rawBody = await request.text()
        const signatureHeader = request.headers.get('x-hub-signature-256')

        const signatureValid = await verifyMetaWebhookSignature(
          rawBody,
          signatureHeader,
          appEnv.META_APP_SECRET,
        )

        let parsedBody: Record<string, unknown> = {}
        try {
          parsedBody = JSON.parse(rawBody) as Record<string, unknown>
        } catch {
          return Response.json({ error: 'Invalid JSON payload' }, { status: 400 })
        }

        if (!appEnv.DATABASE_URL) {
          return Response.json({ error: 'Database not configured' }, { status: 503 })
        }

        const db = createDb(appEnv.DATABASE_URL)

        if (!signatureValid) {
          logger.warn('Rejected WhatsApp webhook with invalid or missing HMAC signature')
          await db.insert(schema.webhookEvents).values({
            provider: 'whatsapp',
            eventType: 'signature_rejected',
            signatureValid: false,
            payload: parsedBody,
            status: 'rejected',
            errorMessage: 'Invalid or missing X-Hub-Signature-256',
          })
          return Response.json({ error: 'Invalid signature' }, { status: 403 })
        }

        const messages = parseWhatsAppWebhookPayload(parsedBody)
        for (const msg of messages) {
          // Resolve tenant dynamically — never fallback to another tenant
          const [account] = await db
            .select({
              merchantId: schema.merchants.id,
            })
            .from(schema.whatsappAccounts)
            .innerJoin(
              schema.merchants,
              eq(schema.whatsappAccounts.merchantId, schema.merchants.id),
            )
            .where(
              and(
                eq(schema.whatsappAccounts.phoneNumberId, msg.phoneNumberId),
                eq(schema.whatsappAccounts.status, 'active'),
                ne(schema.merchants.status, 'suspended'),
              ),
            )
            .limit(1)

          if (!account) {
            logger.warn('Received WhatsApp message for unknown or suspended phone_number_id', {
              phoneNumberId: msg.phoneNumberId,
              messageId: msg.messageId,
            })
            await db
              .insert(schema.webhookEvents)
              .values({
                provider: 'whatsapp',
                externalId: msg.messageId,
                eventType: msg.type,
                signatureValid: true,
                payload: parsedBody,
                status: 'rejected',
                errorMessage: `Unknown or suspended phone_number_id: ${msg.phoneNumberId}`,
              })
              .onConflictDoNothing()
            continue
          }

          // Persistent idempotent deduplication
          const inserted = await db
            .insert(schema.webhookEvents)
            .values({
              merchantId: account.merchantId,
              provider: 'whatsapp',
              externalId: msg.messageId,
              eventType: msg.type,
              signatureValid: true,
              payload: parsedBody,
              status: 'received',
            })
            .onConflictDoNothing()
            .returning({ id: schema.webhookEvents.id })

          if (inserted.length === 0) {
            logger.info('Duplicate WhatsApp message ignored', {
              merchantId: account.merchantId,
              messageId: msg.messageId,
            })
            continue
          }

          const job: WhatsAppQueueJob = {
            webhookEventId: inserted[0].id,
            merchantId: account.merchantId,
            phoneNumberId: msg.phoneNumberId,
            message: msg,
          }

          await env.WA_QUEUE.send(job)
        }

        return new Response('OK', { status: 200 })
      },
    },
  },
})
