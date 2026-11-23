import { describe, expect, it } from 'vitest'
import {
  decryptSecret,
  encryptSecret,
  generateSecureToken,
  hmacSha256Hex,
  sha256Hex,
  timingSafeEqualHex,
} from '../src/lib/crypto'

function makeBase64Key(fillByte: number): string {
  const bytes = new Uint8Array(32).fill(fillByte)
  return btoa(String.fromCharCode(...bytes))
}

describe('crypto utilities', () => {
  const keyA = makeBase64Key(0x11)
  const keyB = makeBase64Key(0x22)

  it('encrypts and decrypts secrets with unique IVs', async () => {
    const secret = 'sk_live_notchpay_super_secret_value'
    const enc1 = await encryptSecret(secret, keyA)
    const enc2 = await encryptSecret(secret, keyA)

    expect(enc1).toMatch(/^v1:/)
    expect(enc2).toMatch(/^v1:/)
    expect(enc1).not.toBe(enc2)

    expect(await decryptSecret(enc1, keyA)).toBe(secret)
    expect(await decryptSecret(enc2, keyA)).toBe(secret)
  })

  it('fails decryption with the wrong key or tampered ciphertext', async () => {
    const enc = await encryptSecret('my-whatsapp-token', keyA)
    await expect(decryptSecret(enc, keyB)).rejects.toThrow()

    const parts = enc.split(':')
    const tampered = `${parts[0]}:${parts[1]}:${parts[2].slice(0, -2)}AA`
    await expect(decryptSecret(tampered, keyA)).rejects.toThrow()
  })

  it('generates URL-safe secure tokens and deterministic SHA-256 hex', async () => {
    const tokenA = generateSecureToken(32)
    const tokenB = generateSecureToken(32)
    expect(tokenA).not.toBe(tokenB)
    expect(tokenA).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(tokenA.length).toBeGreaterThanOrEqual(40)

    const digest = await sha256Hex('hello')
    expect(digest).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824')
  })

  it('computes HMAC-SHA256 and compares hex signatures safely', async () => {
    const sig = await hmacSha256Hex('{"event":"payment.complete"}', 'webhook_secret')
    expect(sig).toHaveLength(64)
    expect(timingSafeEqualHex(sig, sig.toUpperCase())).toBe(true)

    const wrong = `${sig.slice(0, -1)}${sig.endsWith('0') ? '1' : '0'}`
    expect(timingSafeEqualHex(sig, wrong)).toBe(false)
    expect(timingSafeEqualHex(sig, 'not-hex!')).toBe(false)
    expect(timingSafeEqualHex(sig, 'abcd')).toBe(false)
  })
})
