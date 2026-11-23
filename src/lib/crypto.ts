const SECRET_PREFIX = 'v1:'
const IV_BYTES = 12
const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function toArrayBufferView(data: string | Uint8Array): Uint8Array<ArrayBuffer> {
  if (typeof data === 'string') {
    const encoded = textEncoder.encode(data)
    const copy = new Uint8Array(new ArrayBuffer(encoded.byteLength))
    copy.set(encoded)
    return copy
  }
  const copy = new Uint8Array(new ArrayBuffer(data.byteLength))
  copy.set(data)
  return copy
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0')
  }
  return out
}

function hexToBytes(hex: string): Uint8Array | null {
  const clean = hex.trim().toLowerCase()
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-f]+$/.test(clean)) {
    return null
  }
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < clean.length; i += 2) {
    out[i / 2] = Number.parseInt(clean.slice(i, i + 2), 16)
  }
  return out
}

async function importAesKey(base64Key: string, usages: KeyUsage[]): Promise<CryptoKey> {
  const rawKey = base64ToBytes(base64Key.trim())
  if (rawKey.byteLength !== 32) {
    throw new Error('APP_ENCRYPTION_KEY must decode to exactly 32 bytes (256 bits)')
  }
  return crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM' }, false, usages)
}

/**
 * Encrypts a secret string with AES-256-GCM using a random 96-bit IV.
 * Output format: `v1:<iv_base64>:<ciphertext_base64>`.
 */
export async function encryptSecret(plaintext: string, base64Key: string): Promise<string> {
  const key = await importAesKey(base64Key, ['encrypt'])
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    textEncoder.encode(plaintext),
  )
  return `${SECRET_PREFIX}${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(ciphertext))}`
}

/**
 * Decrypts a versioned AES-256-GCM secret produced by `encryptSecret`.
 */
export async function decryptSecret(encoded: string, base64Key: string): Promise<string> {
  if (!encoded.startsWith(SECRET_PREFIX)) {
    throw new Error('Unsupported encrypted secret format')
  }
  const payload = encoded.slice(SECRET_PREFIX.length)
  const parts = payload.split(':')
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error('Malformed encrypted secret payload')
  }

  const key = await importAesKey(base64Key, ['decrypt'])
  const iv = base64ToBytes(parts[0])
  if (iv.byteLength !== IV_BYTES) {
    throw new Error('Invalid AES-GCM IV length')
  }
  const ciphertext = base64ToBytes(parts[1])
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext)
  return textDecoder.decode(plaintext)
}

/**
 * Generates a cryptographically secure URL-safe random token.
 */
export function generateSecureToken(byteLength = 32): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength))
  return bytesToBase64Url(bytes)
}

/**
 * Computes lowercase hex SHA-256 digest of a UTF-8 string.
 */
export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(value))
  return bytesToHex(new Uint8Array(digest))
}

/**
 * Computes lowercase hex HMAC-SHA256 for webhook signing & verification.
 */
export async function hmacSha256Hex(
  payload: string | Uint8Array,
  secret: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    toArrayBufferView(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, toArrayBufferView(payload))
  return bytesToHex(new Uint8Array(sig))
}

/**
 * Constant-time comparison of two hex-encoded digests/signatures.
 * Rejects empty, non-hex, or mismatched-length inputs.
 */
export function timingSafeEqualHex(a: string, b: string): boolean {
  const left = hexToBytes(a)
  const right = hexToBytes(b)
  if (!left || !right || left.length !== right.length) {
    return false
  }
  let diff = 0
  for (let i = 0; i < left.length; i++) {
    diff |= left[i] ^ right[i]
  }
  return diff === 0
}
