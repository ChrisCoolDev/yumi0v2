import type { ParsedWhatsAppMessage } from './providers/whatsapp'

export interface WhatsAppQueueJob {
  webhookEventId: string
  merchantId: string
  phoneNumberId: string
  message: ParsedWhatsAppMessage
}
