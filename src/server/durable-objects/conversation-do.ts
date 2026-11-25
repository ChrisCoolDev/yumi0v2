import { DurableObject } from 'cloudflare:workers'
import type { WhatsAppQueueJob } from '../queue-types'
import { processWhatsAppJob } from '../whatsapp-processor'

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000

/**
 * Per-conversation SQLite Durable Object (`${merchantId}:${customerPhone}`).
 * Guarantees strict FIFO serialization and duplicate suppression for incoming WhatsApp messages.
 */
export class ConversationDO extends DurableObject<Env> {
  private tail: Promise<void> = Promise.resolve()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS processed_messages (
          message_id TEXT PRIMARY KEY,
          processed_at INTEGER NOT NULL
        )
      `)
    })
  }

  private isDuplicate(messageId: string): boolean {
    const rows = this.ctx.storage.sql
      .exec<{ message_id: string }>(
        'SELECT message_id FROM processed_messages WHERE message_id = ? LIMIT 1',
        messageId,
      )
      .toArray()
    return rows.length > 0
  }

  private markProcessed(messageId: string): void {
    const now = Date.now()
    this.ctx.storage.sql.exec(
      'INSERT OR IGNORE INTO processed_messages (message_id, processed_at) VALUES (?, ?)',
      messageId,
      now,
    )
    this.ctx.storage.sql.exec(
      'DELETE FROM processed_messages WHERE processed_at < ?',
      now - SEVEN_DAYS_MS,
    )
  }

  async enqueueMessage(job: WhatsAppQueueJob): Promise<{ duplicate: boolean }> {
    const messageId = job.message.messageId
    if (this.isDuplicate(messageId)) {
      return { duplicate: true }
    }

    let duplicate = false
    const next = this.tail.then(async () => {
      if (this.isDuplicate(messageId)) {
        duplicate = true
        return
      }

      await processWhatsAppJob(job, this.env as unknown as Record<string, unknown>)
      this.markProcessed(messageId)
    })

    // Keep the tail alive even if one message fails so subsequent messages are not permanently blocked
    this.tail = next.catch(() => {})
    await next
    return { duplicate }
  }
}
