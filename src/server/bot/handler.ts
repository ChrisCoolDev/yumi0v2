import { and, eq } from 'drizzle-orm'
import { schema, type Database } from '@/db'
import type { AppEnv } from '@/lib/env'
import { logger } from '@/lib/logger'
import { transcribeWhatsAppAudio } from '../providers/ai'
import {
  downloadMedia,
  type ParsedWhatsAppMessage,
  type WhatsAppCredentials,
} from '../providers/whatsapp'
import type { ResolvedWhatsAppTenant } from '../whatsapp-tenant'
import {
  handleClientMessage,
  loadSession,
  saveSession,
  type BotReply,
} from './client-fsm'
import { findDriverByPhone, handleDriverMessage } from './driver-commands'
import { detectLanguage, t, type Lang } from './i18n'
import { handleMerchantMessage, isMerchantOwner } from './merchant-commands'

export type { BotReply }

async function saveConversationMessages(
  db: Database,
  merchantId: string,
  customerPhone: string,
  role: 'user' | 'assistant',
  contents: string[],
): Promise<void> {
  const rows = contents
    .map((c) => c.trim())
    .filter(Boolean)
    .map((content) => ({
      merchantId,
      customerPhone,
      role,
      content,
    }))

  if (rows.length === 0) return
  await db.insert(schema.conversationMessages).values(rows)
}

function replyContents(replies: BotReply[]): string[] {
  return replies.map((r) => (typeof r === 'string' ? r : r.body))
}

/**
 * Full multi-tenant Phase 5 conversational handler:
 * audio transcription (Whisper), bilingual language detection, strict E.164 role routing
 * (merchant / driver / customer), and stateless DB-backed FSM + AI SDK tool calling.
 */
export async function handleIncomingBotMessage(params: {
  db: Database
  tenant: ResolvedWhatsAppTenant
  creds: WhatsAppCredentials
  message: ParsedWhatsAppMessage
  appEnv: AppEnv
  aiBinding?: Ai
  paymentWorkflow?: Workflow
}): Promise<BotReply[]> {
  const { db, tenant, creds, message, appEnv, aiBinding, paymentWorkflow } = params
  const merchantId = tenant.merchant.id
  const customerPhone = message.from
  const startedAt = Date.now()
  let audioMs: number | undefined

  // 1. Fetch customer (with memory), session, and audio media (if voice note) in parallel
  const [[existingCustomer], session, downloadedAudio] = await Promise.all([
    db
      .select({
        id: schema.customers.id,
        language: schema.customers.language,
        lastAddress: schema.customers.lastAddress,
        lastZoneNumber: schema.customers.lastZoneNumber,
        lastZoneName: schema.customers.lastZoneName,
        lastLat: schema.customers.lastLat,
        lastLng: schema.customers.lastLng,
        lastPaymentMethod: schema.customers.lastPaymentMethod,
        lastPaymentPhone: schema.customers.lastPaymentPhone,
        completedOrdersCount: schema.customers.completedOrdersCount,
      })
      .from(schema.customers)
      .where(
        and(
          eq(schema.customers.merchantId, merchantId),
          eq(schema.customers.phone, customerPhone),
        ),
      )
      .limit(1),
    loadSession(db, merchantId, customerPhone),
    message.type === 'audio' && message.audio?.id
      ? downloadMedia(creds, message.audio.id).catch((err) => {
          logger.warn('Audio download failed', {
            merchantId,
            error: err instanceof Error ? err.message : String(err),
          })
          return null
        })
      : Promise.resolve(null),
  ])

  let lang: Lang =
    existingCustomer?.language === 'en'
      ? 'en'
      : existingCustomer?.language === 'fr'
        ? 'fr'
        : tenant.merchant.language

  const ensureCustomerSynced = async (nextLang: Lang) => {
    if (existingCustomer) {
      await db
        .update(schema.customers)
        .set({
          pushName: message.pushName,
          ...(nextLang !== lang ? { language: nextLang } : {}),
          updatedAt: new Date(),
        })
        .where(eq(schema.customers.id, existingCustomer.id))
    } else {
      await db.insert(schema.customers).values({
        merchantId,
        phone: customerPhone,
        pushName: message.pushName,
        language: nextLang,
      })
    }
  }

  // 2. Resolve text content (handling audio transcription, images, unsupported media)
  let resolvedText = message.text.trim()

  if (message.type === 'audio' && message.audio?.id) {
    if (!downloadedAudio) {
      const replies: BotReply[] = [t(lang, 'audioNotUnderstood')]
      await Promise.all([
        ensureCustomerSynced(lang),
        saveConversationMessages(db, merchantId, customerPhone, 'assistant', replyContents(replies)),
      ])
      return replies
    }

    try {
      const audioStart = Date.now()
      const transcript = await transcribeWhatsAppAudio({
        aiBinding,
        appEnv,
        audioBytes: downloadedAudio,
        mimeType: message.audio.mimeType,
        gatewayId: appEnv.CF_AI_GATEWAY_ID || undefined,
      })
      audioMs = Date.now() - audioStart
      if (!transcript) {
        const replies: BotReply[] = [t(lang, 'audioNotUnderstood')]
        await Promise.all([
          ensureCustomerSynced(lang),
          saveConversationMessages(db, merchantId, customerPhone, 'assistant', replyContents(replies)),
        ])
        return replies
      }
      resolvedText = transcript
    } catch (error) {
      logger.warn('Audio transcription failed', {
        merchantId,
        error: error instanceof Error ? error.message : String(error),
      })
      const replies: BotReply[] = [t(lang, 'audioNotUnderstood')]
      await Promise.all([
        ensureCustomerSynced(lang),
        saveConversationMessages(db, merchantId, customerPhone, 'assistant', replyContents(replies)),
      ])
      return replies
    }
  } else if (message.type === 'image' && !resolvedText) {
    const replies: BotReply[] = [t(lang, 'imageNoCaption')]
    await Promise.all([
      ensureCustomerSynced(lang),
      saveConversationMessages(db, merchantId, customerPhone, 'assistant', replyContents(replies)),
    ])
    return replies
  } else if (message.type === 'unsupported' && !resolvedText) {
    const replies: BotReply[] = [t(lang, 'unsupportedMessage')]
    await Promise.all([
      ensureCustomerSynced(lang),
      saveConversationMessages(db, merchantId, customerPhone, 'assistant', replyContents(replies)),
    ])
    return replies
  }

  // 3. Detect customer language and sync customer + inbound message in parallel
  const detectedLang = detectLanguage(resolvedText, lang)
  const finalLang = detectedLang
  await Promise.all([
    ensureCustomerSynced(finalLang),
    resolvedText
      ? saveConversationMessages(db, merchantId, customerPhone, 'user', [resolvedText])
      : Promise.resolve(),
  ])
  lang = finalLang

  // 4. Strict E.164 role routing
  const lower = resolvedText.toLowerCase()
  let replies: BotReply[]

  if (isMerchantOwner(customerPhone, tenant.merchant.ownerPhone)) {
    if (lower === '#merchant' || lower === '#marchand' || lower === '#admin') {
      await saveSession(db, merchantId, customerPhone, {
        step: session.step,
        greeted: session.greeted,
        data: { ...session.data, merchantClientMode: false },
      })
      replies = [t(lang, 'merchantModeRestored', { merchant: tenant.merchant.name })]
      await saveConversationMessages(db, merchantId, customerPhone, 'assistant', replyContents(replies))
      return replies
    }

    if (!session.data.merchantClientMode) {
      const merchantResult = await handleMerchantMessage({
        db,
        tenant,
        creds,
        text: resolvedText,
        lang,
      })

      if (merchantResult.enterClientMode) {
        await saveSession(db, merchantId, customerPhone, {
          step: 'idle',
          greeted: false,
          data: { ...session.data, merchantClientMode: true },
        })
      }

      replies = merchantResult.replies
      await saveConversationMessages(db, merchantId, customerPhone, 'assistant', replyContents(replies))
      return replies
    }
  } else {
    const driver = findDriverByPhone(customerPhone, tenant.drivers)
    if (driver) {
      replies = await handleDriverMessage({
        db,
        tenant,
        creds,
        driver,
        text: resolvedText,
        lang,
      })
      await saveConversationMessages(db, merchantId, customerPhone, 'assistant', replyContents(replies))
      return replies
    }
  }

  // 6. Customer (or owner testing in #client mode)
  replies = await handleClientMessage({
    db,
    tenant,
    creds,
    message,
    text: resolvedText,
    session,
    customerMemory: existingCustomer
      ? {
          lastAddress: existingCustomer.lastAddress,
          lastZoneNumber: existingCustomer.lastZoneNumber,
          lastZoneName: existingCustomer.lastZoneName,
          lastLat: existingCustomer.lastLat,
          lastLng: existingCustomer.lastLng,
          lastPaymentMethod: existingCustomer.lastPaymentMethod,
          lastPaymentPhone: existingCustomer.lastPaymentPhone,
          completedOrdersCount: existingCustomer.completedOrdersCount,
        }
      : undefined,
    lang,
    aiBinding,
    appEnv,
    paymentWorkflow,
  })

  await saveConversationMessages(db, merchantId, customerPhone, 'assistant', replyContents(replies))

  logger.info('Bot message handled', {
    merchantId,
    messageType: message.type,
    durationMs: Date.now() - startedAt,
    ...(audioMs !== undefined ? { audioMs } : {}),
  })

  return replies
}
