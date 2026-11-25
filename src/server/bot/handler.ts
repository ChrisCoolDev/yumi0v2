import type { Database } from '@/db'
import { schema } from '@/db'
import type {
  InteractiveButton,
  InteractiveListSection,
  ParsedWhatsAppMessage,
} from '../providers/whatsapp'
import type { ResolvedWhatsAppTenant } from '../whatsapp-tenant'

export type BotReply =
  | string
  | { type: 'buttons'; body: string; buttons: InteractiveButton[] }
  | {
      type: 'list'
      body: string
      buttonText: string
      sections: InteractiveListSection[]
    }

/**
 * Phase 4 conversational seam.
 * Persists customer & inbound/outbound messages and handles diagnostic commands (#id, #ping).
 * Phase 5 replaces the fallback branch with the full FSM + AI SDK (Gemma 4 / Gemini + Whisper).
 */
export async function handleIncomingBotMessage(params: {
  db: Database
  tenant: ResolvedWhatsAppTenant
  message: ParsedWhatsAppMessage
}): Promise<BotReply[]> {
  const { db, tenant, message } = params
  const merchantId = tenant.merchant.id
  const customerPhone = message.from

  // Upsert customer record scoped to merchant
  await db
    .insert(schema.customers)
    .values({
      merchantId,
      phone: customerPhone,
      pushName: message.pushName,
      language: tenant.merchant.language,
    })
    .onConflictDoUpdate({
      target: [schema.customers.merchantId, schema.customers.phone],
      set: {
        pushName: message.pushName,
        updatedAt: new Date(),
      },
    })

  const text = message.text.trim()
  if (text) {
    await db.insert(schema.conversationMessages).values({
      merchantId,
      customerPhone,
      role: 'user',
      content: text,
    })
  }

  const lower = text.toLowerCase()
  let replies: BotReply[]

  if (lower === '#id' || lower === '#me') {
    replies = [`Ton identifiant WhatsApp :\n*${customerPhone}*`]
  } else if (lower === '#ping') {
    replies = [`OK — ${tenant.merchant.name} (/${tenant.merchant.slug})`]
  } else {
    replies =
      tenant.merchant.language === 'en'
        ? [
            `Hi ${message.pushName}! Your message to *${tenant.merchant.name}* was received safely. The AI ordering assistant is coming online in the next phase.`,
          ]
        : [
            `Bonjour ${message.pushName} ! Ton message pour *${tenant.merchant.name}* a bien ete recu. L'assistant de commande IA sera active a l'etape suivante.`,
          ]
  }

  for (const r of replies) {
    const content = typeof r === 'string' ? r : r.body
    await db.insert(schema.conversationMessages).values({
      merchantId,
      customerPhone,
      role: 'assistant',
      content,
    })
  }

  return replies
}
