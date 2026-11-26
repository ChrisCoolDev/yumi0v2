import { describe, expect, it } from 'vitest'
import { hmacSha256Hex } from '@/lib/crypto'
import {
  getNotchPayChannel,
  parseNotchPayWebhookPayload,
  verifyNotchPaySignature,
} from '@/server/providers/notchpay'

describe('NotchPay signature verification (fail-closed)', () => {
  it('accepts valid HMAC-SHA256 x-notch-signature digests', async () => {
    const rawBody = JSON.stringify({
      event: 'payment.complete',
      data: { reference: 'trx.123', status: 'complete', amount: 5000 },
    })
    const webhookHash = 'whsec_test_secret_123456'
    const sig = await hmacSha256Hex(rawBody, webhookHash)

    expect(await verifyNotchPaySignature(rawBody, sig, webhookHash)).toBe(true)
    expect(await verifyNotchPaySignature(rawBody, sig.toUpperCase(), webhookHash)).toBe(true)
  })

  it('rejects tampered payloads, wrong secret, missing signature, or empty webhookHash', async () => {
    const rawBody = JSON.stringify({ event: 'payment.complete', data: { reference: 'trx.123' } })
    const webhookHash = 'whsec_test_secret_123456'
    const sig = await hmacSha256Hex(rawBody, webhookHash)

    expect(
      await verifyNotchPaySignature(`${rawBody} `, sig, webhookHash),
    ).toBe(false)
    expect(await verifyNotchPaySignature(rawBody, sig, 'wrong_secret')).toBe(false)
    expect(await verifyNotchPaySignature(rawBody, null, webhookHash)).toBe(false)
    expect(await verifyNotchPaySignature(rawBody, '', webhookHash)).toBe(false)
    expect(await verifyNotchPaySignature(rawBody, sig, '')).toBe(false)
    expect(await verifyNotchPaySignature(rawBody, sig, '   ')).toBe(false)
  })
})

describe('NotchPay payload parsing & channel mapping', () => {
  it('parses payment.complete and merchant_reference payloads', () => {
    const parsed = parseNotchPayWebhookPayload({
      event: 'payment.complete',
      data: {
        reference: 'trx.abc999',
        merchant_reference: 'CMD-12-abcdef01',
        status: 'complete',
        amount: 4500,
        currency: 'XAF',
      },
    })

    expect(parsed).toEqual({
      event: 'payment.complete',
      reference: 'trx.abc999',
      merchantReference: 'CMD-12-abcdef01',
      status: 'complete',
      amount: 4500,
      currency: 'XAF',
    })
  })

  it('handles top-level fallback fields and malformed inputs safely', () => {
    expect(
      parseNotchPayWebhookPayload({
        type: 'payment.failed',
        reference: 'trx.fail',
        status: 'failed',
      }),
    ).toEqual({
      event: 'payment.failed',
      reference: 'trx.fail',
      merchantReference: null,
      status: 'failed',
      amount: null,
      currency: null,
    })

    expect(parseNotchPayWebhookPayload(null)).toEqual({
      event: '',
      reference: null,
      merchantReference: null,
      status: null,
      amount: null,
      currency: null,
    })
  })

  it('maps Mobile Money methods to NotchPay Cameroon channel codes', () => {
    expect(getNotchPayChannel('mtn')).toBe('cm.mtn')
    expect(getNotchPayChannel('orange')).toBe('cm.orange')
  })
})
