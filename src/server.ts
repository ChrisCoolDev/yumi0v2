import handler from '@tanstack/react-start/server-entry'
import { logger } from '@/lib/logger'
import type { WhatsAppQueueJob } from '@/server/queue-types'

export { ConversationDO } from '@/server/durable-objects/conversation-do'
export { PaymentVerificationWorkflow } from '@/server/workflows/payment-verification'

export default {
  async fetch(request: Request): Promise<Response> {
    return handler.fetch(request)
  },

  async queue(batch: MessageBatch<WhatsAppQueueJob>, env: Env): Promise<void> {
    for (const msg of batch.messages) {
      const job = msg.body
      try {
        const key = `${job.merchantId}:${job.message.from}`
        const stub = env.CONVERSATION_DO.getByName(key)
        await stub.enqueueMessage(job)
        msg.ack()
      } catch (error) {
        logger.error('Failed to process WhatsApp queue message', {
          merchantId: job?.merchantId,
          messageId: job?.message?.messageId,
          attempts: msg.attempts,
          error,
        })
        msg.retry({ delaySeconds: Math.min(30 * msg.attempts, 300) })
      }
    }
  },
} satisfies ExportedHandler<Env, WhatsAppQueueJob>
