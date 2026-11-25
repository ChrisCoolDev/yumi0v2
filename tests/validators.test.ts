import { describe, expect, it } from 'vitest'
import {
  saveDriverSchema,
  saveProductSchema,
  saveZoneSchema,
  slugSchema,
  validateNotchPaySecrets,
  validateWhatsAppToken,
} from '../src/lib/validators'

describe('domain validators', () => {
  it('validates merchant slugs strictly', () => {
    expect(slugSchema.parse('Resto-Akwa')).toBe('resto-akwa')
    expect(slugSchema.parse('shop123')).toBe('shop123')
    expect(() => slugSchema.parse('a')).toThrow()
    expect(() => slugSchema.parse('resto_akwa')).toThrow()
    expect(() => slugSchema.parse('-bad-slug')).toThrow()
  })

  it('rejects negative product and zone prices', () => {
    const validProduct = saveProductSchema.parse({
      categoryId: '550e8400-e29b-41d4-a716-446655440000',
      name: 'Poulet DG',
      price: '3500',
    })
    expect(validProduct.price).toBe(3500)

    expect(() =>
      saveProductSchema.parse({
        categoryId: '550e8400-e29b-41d4-a716-446655440000',
        name: 'Bad',
        price: -100,
      }),
    ).toThrow()

    expect(() =>
      saveZoneSchema.parse({
        quarter: 'Akwa',
        name: 'Centre',
        price: -1,
      }),
    ).toThrow()
  })

  it('enforces mandatory NotchPay secretKey and webhookHash on initial setup', () => {
    expect(validateNotchPaySecrets({ secretKey: '', webhookHash: 'wh_1' }, false)).toEqual({
      valid: false,
      message: 'La cle secrete NotchPay est obligatoire lors de la configuration initiale.',
    })
    expect(validateNotchPaySecrets({ secretKey: 'sk_1', webhookHash: '' }, false)).toEqual({
      valid: false,
      message:
        'Le Webhook Hash NotchPay est obligatoire pour securiser la verification des paiements.',
    })
    expect(validateNotchPaySecrets({ secretKey: 'sk_1', webhookHash: 'wh_1' }, false)).toEqual({
      valid: true,
    })

    // Allows blank secrets on subsequent updates (preserves encrypted secrets in DB)
    expect(validateNotchPaySecrets({ secretKey: '', webhookHash: '' }, true)).toEqual({
      valid: true,
    })
  })

  it('enforces mandatory WhatsApp token on initial setup', () => {
    expect(validateWhatsAppToken({ accessToken: '' }, false).valid).toBe(false)
    expect(validateWhatsAppToken({ accessToken: 'EAAG_123' }, false).valid).toBe(true)
    expect(validateWhatsAppToken({ accessToken: '' }, true).valid).toBe(true)
  })

  it('normalizes driver phone numbers and rejects invalid ones', () => {
    const driver = saveDriverSchema.parse({ name: 'Paul', phone: '0650123456' })
    expect(driver.phone).toBe('237650123456')

    expect(() => saveDriverSchema.parse({ name: 'Paul', phone: '123' })).toThrow()
  })
})
