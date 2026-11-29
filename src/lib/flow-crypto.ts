import { hmacSha256Hex, timingSafeEqualHex } from './crypto'

export class FlowCryptoError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FlowCryptoError'
  }
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const clean = b64.replace(/\s+/g, '')
  const binary = atob(clean)
  const buffer = new ArrayBuffer(binary.length)
  const bytes = new Uint8Array(buffer)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 8192
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length))
    parts.push(String.fromCharCode(...slice))
  }
  return btoa(parts.join(''))
}

function normalizePrivateKeyToDer(rawKey: string): Uint8Array<ArrayBuffer> {
  let text = rawKey.trim().replace(/\\n/g, '\n')
  if (!text) {
    throw new FlowCryptoError('Missing WhatsApp Flow RSA private key')
  }

  // Support Base64-encoded PEM stored as single-line env var
  if (!text.includes('-----BEGIN')) {
    try {
      const decoded = atob(text.replace(/\s+/g, ''))
      if (decoded.includes('-----BEGIN')) {
        text = decoded
      }
    } catch {
      // Treat as raw DER Base64
    }
  }

  const base64Body = text
    .replace(/-----BEGIN [A-Z0-9 ]+-----/g, '')
    .replace(/-----END [A-Z0-9 ]+-----/g, '')
    .replace(/\s+/g, '')

  if (!base64Body) {
    throw new FlowCryptoError('Empty WhatsApp Flow private key body')
  }

  return base64ToBytes(base64Body)
}

/**
 * Imports a PKCS#8 RSA private key for Meta WhatsApp Flow RSA-OAEP SHA-256 decryption.
 */
export async function importFlowPrivateKey(rawKey: string): Promise<CryptoKey> {
  try {
    const der = normalizePrivateKeyToDer(rawKey)
    return await crypto.subtle.importKey(
      'pkcs8',
      der,
      { name: 'RSA-OAEP', hash: 'SHA-256' },
      false,
      ['decrypt'],
    )
  } catch (err) {
    if (err instanceof FlowCryptoError) throw err
    throw new FlowCryptoError(
      `Failed to import Flow private key: ${err instanceof Error ? err.message : String(err)}`,
    )
  }
}

export interface EncryptedFlowPayload {
  encrypted_aes_key: string
  encrypted_flow_data: string
  initial_vector: string
}

/**
 * Decrypts a Meta WhatsApp Flow endpoint request using RSA-OAEP (SHA-256) + AES-128-GCM.
 * Throws `FlowCryptoError` on any cryptographic error so the route returns HTTP 421.
 */
export async function decryptFlowRequest(
  payload: EncryptedFlowPayload,
  privateKeyRaw: string,
): Promise<{
  decryptedBody: Record<string, unknown>
  aesKeyBytes: Uint8Array<ArrayBuffer>
  initialVector: Uint8Array<ArrayBuffer>
}> {
  if (
    !payload?.encrypted_aes_key ||
    !payload?.encrypted_flow_data ||
    !payload?.initial_vector
  ) {
    throw new FlowCryptoError('Incomplete encrypted Flow payload')
  }

  try {
    const privateKey = await importFlowPrivateKey(privateKeyRaw)
    const encryptedAesKey = base64ToBytes(payload.encrypted_aes_key)
    const encryptedFlowData = base64ToBytes(payload.encrypted_flow_data)
    const initialVector = base64ToBytes(payload.initial_vector)

    const aesKeyBuffer = await crypto.subtle.decrypt(
      { name: 'RSA-OAEP' },
      privateKey,
      encryptedAesKey,
    )
    const aesKeyBytes = new Uint8Array(aesKeyBuffer)

    const aesCryptoKey = await crypto.subtle.importKey(
      'raw',
      aesKeyBytes,
      { name: 'AES-GCM' },
      false,
      ['decrypt'],
    )

    const decryptedBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: initialVector, tagLength: 128 },
      aesCryptoKey,
      encryptedFlowData,
    )

    const jsonText = new TextDecoder().decode(decryptedBuffer)
    const parsed = JSON.parse(jsonText) as Record<string, unknown>

    return {
      decryptedBody: parsed,
      aesKeyBytes,
      initialVector,
    }
  } catch (err) {
    if (err instanceof FlowCryptoError) throw err
    throw new FlowCryptoError(
      `Flow request decryption failed: ${err instanceof Error ? err.message : String(err)}`,
    )
  }
}

/**
 * Encrypts a Flow endpoint response using AES-128-GCM and Meta's bit-inverted IV.
 */
export async function encryptFlowResponse(
  responseObj: Record<string, unknown>,
  aesKeyBytes: Uint8Array<ArrayBuffer>,
  initialVector: Uint8Array<ArrayBuffer>,
): Promise<string> {
  const flippedBuffer = new ArrayBuffer(initialVector.length)
  const flippedIv = new Uint8Array(flippedBuffer)
  for (let i = 0; i < initialVector.length; i++) {
    flippedIv[i] = (initialVector[i] ?? 0) ^ 0xff
  }

  const aesCryptoKey = await crypto.subtle.importKey(
    'raw',
    aesKeyBytes,
    { name: 'AES-GCM' },
    false,
    ['encrypt'],
  )

  const plaintext = new TextEncoder().encode(JSON.stringify(responseObj))
  const ciphertextBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: flippedIv, tagLength: 128 },
    aesCryptoKey,
    plaintext,
  )

  return bytesToBase64(new Uint8Array(ciphertextBuffer))
}

/**
 * Creates a compact HMAC-SHA256 signed `flow_token` binding tenant, customer phone, language, and expiry.
 */
export async function createFlowToken(
  params: {
    merchantId: string
    customerPhone: string
    lang: 'fr' | 'en'
    ttlSeconds?: number
  },
  secret: string,
): Promise<string> {
  if (!secret) {
    throw new Error('Missing secret for createFlowToken')
  }
  const ttl = params.ttlSeconds ?? 3600
  const expSec = Math.floor(Date.now() / 1000) + Math.max(60, Math.trunc(ttl))
  const cleanPhone = params.customerPhone.replace(/\./g, '')
  const body = `v1.${params.merchantId}.${cleanPhone}.${params.lang}.${expSec}`
  const sigHex = await hmacSha256Hex(body, secret)
  return `${body}.${sigHex.slice(0, 32)}`
}

/**
 * Verifies a signed `flow_token` in constant time and checks expiration.
 */
export async function verifyFlowToken(
  token: string,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<{ merchantId: string; customerPhone: string; lang: 'fr' | 'en' } | null> {
  if (!token || !secret) return null
  const parts = token.split('.')
  if (parts.length !== 6) return null

  const [version, merchantId, customerPhone, langRaw, expRaw, sig32] = parts
  if (version !== 'v1' || !merchantId || !customerPhone || !sig32 || sig32.length !== 32) {
    return null
  }
  if (langRaw !== 'fr' && langRaw !== 'en') return null
  if (!/^\d+$/.test(expRaw ?? '')) return null

  const expSec = Number.parseInt(expRaw!, 10)
  if (!Number.isFinite(expSec) || expSec < nowSec) {
    return null
  }

  const body = `v1.${merchantId}.${customerPhone}.${langRaw}.${expRaw}`
  const expectedSigHex = await hmacSha256Hex(body, secret)
  if (!timingSafeEqualHex(sig32, expectedSigHex.slice(0, 32))) {
    return null
  }

  return {
    merchantId,
    customerPhone,
    lang: langRaw,
  }
}
