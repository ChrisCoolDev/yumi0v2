import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { createDb } from '@/db'
import { parseEnv } from '@/lib/env'
import {
  decryptFlowRequest,
  encryptFlowResponse,
  FlowCryptoError,
  type EncryptedFlowPayload,
} from '@/lib/flow-crypto'
import { logger } from '@/lib/logger'
import { verifyMetaWebhookSignature } from '@/server/providers/whatsapp'
import { handleFlowDataExchange } from '@/server/providers/whatsapp-flow'

export const Route = createFileRoute('/api/webhooks/whatsapp-flow')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const appEnv = parseEnv(env as unknown as Record<string, unknown>)
        const rawBody = await request.text()

        const signatureValid = await verifyMetaWebhookSignature(
          rawBody,
          request.headers.get('x-hub-signature-256'),
          appEnv.META_APP_SECRET,
        )

        if (!signatureValid) {
          logger.warn('Rejected WhatsApp Flow endpoint request with invalid HMAC signature')
          return Response.json({ error: 'Invalid signature' }, { status: 403 })
        }

        if (!appEnv.WHATSAPP_FLOW_PRIVATE_KEY || !appEnv.DATABASE_URL) {
          logger.error('WhatsApp Flow endpoint missing WHATSAPP_FLOW_PRIVATE_KEY or DATABASE_URL')
          return Response.json({ error: 'Flow endpoint not configured' }, { status: 503 })
        }

        let payload: EncryptedFlowPayload
        try {
          payload = JSON.parse(rawBody) as EncryptedFlowPayload
        } catch {
          return Response.json({ error: 'Invalid JSON payload' }, { status: 400 })
        }

        try {
          const { decryptedBody, aesKeyBytes, initialVector } = await decryptFlowRequest(
            payload,
            appEnv.WHATSAPP_FLOW_PRIVATE_KEY,
          )

          const db = createDb(appEnv.DATABASE_URL)
          const responsePayload = await handleFlowDataExchange({
            db,
            appEnv,
            decryptedBody,
          })

          const encryptedResponse = await encryptFlowResponse(
            responsePayload,
            aesKeyBytes,
            initialVector,
          )

          return new Response(encryptedResponse, {
            status: 200,
            headers: { 'Content-Type': 'text/plain' },
          })
        } catch (error) {
          if (error instanceof FlowCryptoError) {
            logger.warn('WhatsApp Flow decryption failed (returning HTTP 421)', {
              error: error.message,
            })
            return new Response('Decryption failed', { status: 421 })
          }

          logger.error('WhatsApp Flow endpoint processing error', {
            error: error instanceof Error ? error.message : String(error),
          })
          return Response.json({ error: 'Flow processing failed' }, { status: 500 })
        }
      },
    },
  },
})
