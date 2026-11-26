import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { createDb, schema } from '@/db'
import { parseEnv } from '@/lib/env'
import {
  loadMerchantNotchPayCredentials,
  settleOrderPaymentFailure,
  settleOrderPaymentSuccess,
} from '../payments/settlement'
import { verifyNotchPayTransaction } from '../providers/notchpay'

export interface PaymentVerificationParams {
  merchantId: string
  orderId: string
  orderNumber: string
  providerReference: string
}

const POLL_DELAYS = [
  '20 seconds',
  '25 seconds',
  '30 seconds',
  '35 seconds',
  '35 seconds',
  '35 seconds',
] as const

export class PaymentVerificationWorkflow extends WorkflowEntrypoint<
  Env,
  PaymentVerificationParams
> {
  async run(event: WorkflowEvent<PaymentVerificationParams>, step: WorkflowStep) {
    const appEnv = parseEnv(this.env as unknown as Record<string, unknown>)
    if (!appEnv.DATABASE_URL || !appEnv.APP_ENCRYPTION_KEY) {
      return { done: true, status: 'missing_env' }
    }

    for (let i = 0; i < POLL_DELAYS.length; i++) {
      await step.sleep(`wait-payment-check-${i + 1}`, POLL_DELAYS[i]!)

      const outcome = await step.do(`verify-payment-${i + 1}`, async () => {
        const db = createDb(appEnv.DATABASE_URL)

        const [order] = await db
          .select({ status: schema.orders.status })
          .from(schema.orders)
          .where(eq(schema.orders.id, event.payload.orderId))
          .limit(1)

        if (!order || order.status !== 'awaiting_payment') {
          return { done: true, status: order?.status ?? 'missing' }
        }

        const creds = await loadMerchantNotchPayCredentials(
          db,
          event.payload.merchantId,
          appEnv.APP_ENCRYPTION_KEY,
        )
        if (!creds) {
          return { done: true, status: 'missing_creds' }
        }

        const verification = await verifyNotchPayTransaction(creds, event.payload.providerReference)
        if (!verification.success) {
          return { done: false, status: 'pending' }
        }

        if (verification.status === 'complete') {
          await settleOrderPaymentSuccess({
            db,
            appEnv,
            orderId: event.payload.orderId,
            providerReference: event.payload.providerReference,
            rawPayload: verification.raw,
          })
          return { done: true, status: 'paid' }
        }

        if (
          verification.status === 'failed' ||
          verification.status === 'canceled' ||
          verification.status === 'expired'
        ) {
          await settleOrderPaymentFailure({
            db,
            appEnv,
            orderId: event.payload.orderId,
            providerReference: event.payload.providerReference,
            reason: verification.status,
            rawPayload: verification.raw,
          })
          return { done: true, status: verification.status }
        }

        return { done: false, status: verification.status }
      })

      if (outcome.done) {
        return outcome
      }
    }

    await step.do('expire-unpaid-order', async () => {
      const db = createDb(appEnv.DATABASE_URL)
      await settleOrderPaymentFailure({
        db,
        appEnv,
        orderId: event.payload.orderId,
        providerReference: event.payload.providerReference,
        reason: 'expired',
      })
      return { expired: true }
    })

    return { done: true, status: 'expired' }
  }
}
