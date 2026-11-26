import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { eq, or } from 'drizzle-orm'
import { createDb, schema } from '@/db'
import { parseEnv } from '@/lib/env'
import { logger } from '@/lib/logger'
import {
  loadMerchantNotchPayCredentials,
  settleOrderPaymentFailure,
  settleOrderPaymentSuccess,
} from '@/server/payments/settlement'
import {
  parseNotchPayWebhookPayload,
  verifyNotchPaySignature,
} from '@/server/providers/notchpay'

export const Route = createFileRoute('/api/webhooks/notchpay')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const appEnv = parseEnv(env as unknown as Record<string, unknown>)
        const rawBody = await request.text()

        let parsedBody: Record<string, unknown> = {}
        try {
          parsedBody = JSON.parse(rawBody) as Record<string, unknown>
        } catch {
          return Response.json({ error: 'Invalid JSON payload' }, { status: 400 })
        }

        if (!appEnv.DATABASE_URL || !appEnv.APP_ENCRYPTION_KEY) {
          return Response.json({ error: 'Server configuration incomplete' }, { status: 503 })
        }

        const db = createDb(appEnv.DATABASE_URL)
        const parsed = parseNotchPayWebhookPayload(parsedBody)
        const signatureHeader = request.headers.get('x-notch-signature')

        if (!parsed.reference && !parsed.merchantReference) {
          await db.insert(schema.webhookEvents).values({
            provider: 'notchpay',
            eventType: parsed.event || 'missing_reference',
            signatureValid: false,
            payload: parsedBody,
            status: 'rejected',
            errorMessage: 'Missing transaction reference in NotchPay payload',
          })
          return Response.json({ error: 'Missing reference' }, { status: 400 })
        }

        const lookupRefs = [parsed.reference, parsed.merchantReference].filter(
          (v): v is string => Boolean(v),
        )

        let [order] = await db
          .select()
          .from(schema.orders)
          .where(
            lookupRefs.length === 2
              ? or(
                  eq(schema.orders.paymentReference, lookupRefs[0]!),
                  eq(schema.orders.paymentReference, lookupRefs[1]!),
                )
              : eq(schema.orders.paymentReference, lookupRefs[0]!),
          )
          .limit(1)

        if (!order && parsed.reference) {
          const [paymentRow] = await db
            .select({ orderId: schema.payments.orderId })
            .from(schema.payments)
            .where(eq(schema.payments.providerReference, parsed.reference))
            .limit(1)

          if (paymentRow?.orderId) {
            const [foundOrder] = await db
              .select()
              .from(schema.orders)
              .where(eq(schema.orders.id, paymentRow.orderId))
              .limit(1)
            order = foundOrder
          }
        }

        if (!order) {
          await db.insert(schema.webhookEvents).values({
            provider: 'notchpay',
            eventType: parsed.event || 'order_not_found',
            signatureValid: false,
            payload: parsedBody,
            status: 'rejected',
            errorMessage: `Order not found for reference ${lookupRefs.join(', ')}`,
          })
          return Response.json({ error: 'Order not found' }, { status: 404 })
        }

        const creds = await loadMerchantNotchPayCredentials(
          db,
          order.merchantId,
          appEnv.APP_ENCRYPTION_KEY,
        )

        // Fail-closed signature check
        const signatureValid = creds
          ? await verifyNotchPaySignature(rawBody, signatureHeader, creds.webhookHash)
          : false

        if (!signatureValid) {
          logger.warn('Rejected NotchPay webhook with invalid or missing signature', {
            merchantId: order.merchantId,
            orderId: order.id,
          })
          await db.insert(schema.webhookEvents).values({
            merchantId: order.merchantId,
            provider: 'notchpay',
            eventType: parsed.event || 'signature_rejected',
            signatureValid: false,
            payload: parsedBody,
            status: 'rejected',
            errorMessage: 'Invalid or missing x-notch-signature',
          })
          return Response.json({ error: 'Invalid signature' }, { status: 403 })
        }

        const dedupRef = parsed.reference ?? parsed.merchantReference ?? order.id
        const dedupEvent = parsed.event || parsed.status || 'event'
        const externalId = `${dedupRef}:${dedupEvent}`

        const inserted = await db
          .insert(schema.webhookEvents)
          .values({
            merchantId: order.merchantId,
            provider: 'notchpay',
            externalId,
            eventType: dedupEvent,
            signatureValid: true,
            payload: parsedBody,
            status: 'received',
          })
          .onConflictDoNothing()
          .returning({ id: schema.webhookEvents.id })

        if (inserted.length === 0) {
          logger.info('Duplicate NotchPay webhook ignored', {
            merchantId: order.merchantId,
            externalId,
          })
          return Response.json({ ok: true, duplicate: true }, { status: 200 })
        }

        const eventRowId = inserted[0]!.id
        const providerRef = parsed.reference ?? order.paymentReference ?? dedupRef

        try {
          if (parsed.event === 'payment.complete' || parsed.status === 'complete') {
            await settleOrderPaymentSuccess({
              db,
              appEnv,
              orderId: order.id,
              providerReference: providerRef,
              rawPayload: parsedBody,
            })
          } else if (
            parsed.event === 'payment.failed' ||
            parsed.event === 'payment.canceled' ||
            parsed.event === 'payment.expired' ||
            parsed.status === 'failed' ||
            parsed.status === 'canceled' ||
            parsed.status === 'expired'
          ) {
            const reason =
              parsed.event === 'payment.canceled' || parsed.status === 'canceled'
                ? 'canceled'
                : parsed.event === 'payment.expired' || parsed.status === 'expired'
                  ? 'expired'
                  : 'failed'

            await settleOrderPaymentFailure({
              db,
              appEnv,
              orderId: order.id,
              providerReference: providerRef,
              reason,
              rawPayload: parsedBody,
            })
          }

          await db
            .update(schema.webhookEvents)
            .set({ status: 'processed', processedAt: new Date() })
            .where(eq(schema.webhookEvents.id, eventRowId))
        } catch (error) {
          const errMsg = error instanceof Error ? error.message : String(error)
          await db
            .update(schema.webhookEvents)
            .set({ status: 'failed', errorMessage: errMsg })
            .where(eq(schema.webhookEvents.id, eventRowId))
          throw error
        }

        return Response.json({ ok: true }, { status: 200 })
      },
    },
  },
})
