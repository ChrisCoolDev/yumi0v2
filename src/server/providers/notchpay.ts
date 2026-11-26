import { hmacSha256Hex, timingSafeEqualHex } from '@/lib/crypto'
import { logger } from '@/lib/logger'

export interface NotchPayCredentials {
  publicKey: string
  secretKey: string
  webhookHash: string
  sandbox: boolean
}

export interface ParsedNotchPayWebhook {
  event: string
  reference: string | null
  merchantReference: string | null
  status: string | null
  amount: number | null
  currency: string | null
}

const NOTCHPAY_BASE_URL = 'https://api.notchpay.co'
const REQUEST_TIMEOUT_MS = 15_000

export function getNotchPayChannel(method: 'mtn' | 'orange'): 'cm.mtn' | 'cm.orange' {
  return method === 'mtn' ? 'cm.mtn' : 'cm.orange'
}

/**
 * Verifies NotchPay's `x-notch-signature` HMAC-SHA256 hex digest in constant time.
 * Fail-closed: returns false if webhookHash or signatureHeader is missing or blank.
 */
export async function verifyNotchPaySignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookHash: string,
): Promise<boolean> {
  const secret = webhookHash.trim()
  const sig = signatureHeader?.trim() ?? ''
  if (!secret || !sig) return false

  const expectedHex = await hmacSha256Hex(rawBody, secret)
  return timingSafeEqualHex(sig.toLowerCase(), expectedHex.toLowerCase())
}

/**
 * Normalizes NotchPay webhook JSON payloads across `event` / `type` and nested `data` shapes.
 */
export function parseNotchPayWebhookPayload(body: unknown): ParsedNotchPayWebhook {
  if (!body || typeof body !== 'object') {
    return {
      event: '',
      reference: null,
      merchantReference: null,
      status: null,
      amount: null,
      currency: null,
    }
  }

  const root = body as Record<string, unknown>
  const data =
    root.data && typeof root.data === 'object'
      ? (root.data as Record<string, unknown>)
      : ({} as Record<string, unknown>)

  const eventRaw = root.event ?? root.type
  const event = typeof eventRaw === 'string' ? eventRaw.trim() : ''

  const refRaw = data.reference ?? root.reference
  const reference = typeof refRaw === 'string' && refRaw.trim() ? refRaw.trim() : null

  const merchantRefRaw = data.merchant_reference ?? root.merchant_reference
  const merchantReference =
    typeof merchantRefRaw === 'string' && merchantRefRaw.trim() ? merchantRefRaw.trim() : null

  const statusRaw = data.status ?? root.status
  const status = typeof statusRaw === 'string' && statusRaw.trim() ? statusRaw.trim() : null

  const amountRaw = data.amount ?? root.amount
  const amount = typeof amountRaw === 'number' && Number.isFinite(amountRaw) ? amountRaw : null

  const currencyRaw = data.currency ?? root.currency
  const currency = typeof currencyRaw === 'string' && currencyRaw.trim() ? currencyRaw.trim() : null

  return {
    event,
    reference,
    merchantReference,
    status,
    amount,
    currency,
  }
}

function buildAuthHeaders(creds: NotchPayCredentials): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: creds.publicKey,
  }
  if (creds.secretKey) {
    headers['X-Grant'] = creds.secretKey
  }
  return headers
}

export async function initializeNotchPayPayment(
  creds: NotchPayCredentials,
  params: {
    amount: number
    currency?: string
    reference: string
    description: string
    email?: string
    phone: string
  },
): Promise<
  | { success: true; providerReference: string; authorizationUrl: string | null }
  | { success: false; error: string }
> {
  if (!creds.publicKey) {
    return { success: false, error: 'Clé publique NotchPay manquante.' }
  }

  try {
    const response = await fetch(`${NOTCHPAY_BASE_URL}/payments`, {
      method: 'POST',
      headers: buildAuthHeaders(creds),
      body: JSON.stringify({
        amount: params.amount,
        currency: params.currency ?? 'XAF',
        reference: params.reference,
        description: params.description,
        email: params.email || `client_${params.phone}@whatsapp.local`,
        phone: params.phone,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })

    const data = (await response.json().catch(() => ({}))) as {
      message?: string
      authorization_url?: string
      transaction?: { reference?: string }
    }

    if (!response.ok) {
      logger.warn('NotchPay payment initialization failed', {
        status: response.status,
        message: data.message,
      })
      return { success: false, error: data.message || `NotchPay HTTP ${response.status}` }
    }

    return {
      success: true,
      providerReference: data.transaction?.reference || params.reference,
      authorizationUrl: data.authorization_url || null,
    }
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error)
    logger.warn('NotchPay initialization network error', { error: errMsg })
    return { success: false, error: errMsg }
  }
}

export async function chargeNotchPayMobileMoney(
  creds: NotchPayCredentials,
  params: {
    providerReference: string
    channel: 'cm.mtn' | 'cm.orange'
    phone: string
  },
): Promise<{ success: true; status: string } | { success: false; error: string }> {
  try {
    const response = await fetch(
      `${NOTCHPAY_BASE_URL}/payments/${encodeURIComponent(params.providerReference)}`,
      {
        method: 'PUT',
        headers: buildAuthHeaders(creds),
        body: JSON.stringify({
          channel: params.channel,
          data: { phone: params.phone },
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    )

    const data = (await response.json().catch(() => ({}))) as {
      message?: string
      transaction?: { status?: string }
    }

    if (!response.ok) {
      logger.warn('NotchPay charge Mobile Money failed', {
        status: response.status,
        message: data.message,
        channel: params.channel,
      })
      return { success: false, error: data.message || `NotchPay HTTP ${response.status}` }
    }

    return {
      success: true,
      status: data.transaction?.status || 'pending',
    }
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error)
    logger.warn('NotchPay charge network error', { error: errMsg })
    return { success: false, error: errMsg }
  }
}

export async function verifyNotchPayTransaction(
  creds: NotchPayCredentials,
  providerReference: string,
): Promise<
  | {
      success: true
      status: string
      amount?: number
      currency?: string
      raw: Record<string, unknown>
    }
  | { success: false; error: string }
> {
  try {
    const response = await fetch(
      `${NOTCHPAY_BASE_URL}/payments/${encodeURIComponent(providerReference)}`,
      {
        method: 'GET',
        headers: buildAuthHeaders(creds),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    )

    const data = (await response.json().catch(() => ({}))) as Record<string, unknown> & {
      message?: string
      transaction?: { status?: string; amount?: number; currency?: string }
    }

    if (!response.ok) {
      return { success: false, error: data.message || `NotchPay HTTP ${response.status}` }
    }

    return {
      success: true,
      status: data.transaction?.status || 'unknown',
      amount: data.transaction?.amount,
      currency: data.transaction?.currency,
      raw: data,
    }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) }
  }
}
