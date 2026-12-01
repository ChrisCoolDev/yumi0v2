import { describe, expect, it } from 'vitest'
import {
  optionalMediaUrlSchema,
  saveCategorySchema,
  saveDriverSchema,
  saveProductSchema,
  saveZoneSchema,
  slugSchema,
  updateStoreProfileSchema,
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

  it('validates optional media URLs and Storefront Branding fields strictly', () => {
    const validR2Url =
      '/api/media/merchants/51f1637a-fcfd-42d0-aabf-02264539e275/cover/a1b2c3d4-e5f6-4789-abcd-0123456789ef.webp'
    const validLogoUrl =
      '/api/media/merchants/51f1637a-fcfd-42d0-aabf-02264539e275/logo/a1b2c3d4-e5f6-4789-abcd-0123456789ef.png'

    expect(optionalMediaUrlSchema.parse('')).toBe('')
    expect(optionalMediaUrlSchema.parse(undefined)).toBe('')
    expect(optionalMediaUrlSchema.parse(validR2Url)).toBe(validR2Url)
    expect(optionalMediaUrlSchema.parse('https://cdn.example.com/banner.jpg')).toBe(
      'https://cdn.example.com/banner.jpg',
    )

    expect(() => optionalMediaUrlSchema.parse('javascript:alert(1)')).toThrow()
    expect(() => optionalMediaUrlSchema.parse('http://insecure.example.com/a.jpg')).toThrow()
    expect(() => optionalMediaUrlSchema.parse('data:image/png;base64,AAAA')).toThrow()
    expect(() => optionalMediaUrlSchema.parse('/api/media/../secret.png')).toThrow()

    const profile = updateStoreProfileSchema.parse({
      name: 'Friends Food',
      maxCashOrderAmount: null,
      coverImageUrl: validR2Url,
      logoImageUrl: validLogoUrl,
      addressText: 'Bonapriso, Rue Koloko',
      deliveryTimeText: 'Livraison en 30 min',
    })

    expect(profile.coverImageUrl).toBe(validR2Url)
    expect(profile.logoImageUrl).toBe(validLogoUrl)
    expect(profile.addressText).toBe('Bonapriso, Rue Koloko')
    expect(profile.deliveryTimeText).toBe('Livraison en 30 min')
  })

  it('validates curated Category Visual icon keys and R2 imageUrl', () => {
    const validCatUrl =
      '/api/media/merchants/51f1637a-fcfd-42d0-aabf-02264539e275/categories/a1b2c3d4-e5f6-4789-abcd-0123456789ef.webp'

    const parsed = saveCategorySchema.parse({
      name: 'Grillades',
      icon: 'grill',
      imageUrl: validCatUrl,
    })
    expect(parsed.icon).toBe('grill')
    expect(parsed.imageUrl).toBe(validCatUrl)

    expect(saveCategorySchema.parse({ name: 'Plats', icon: '' }).icon).toBe('')

    expect(() =>
      saveCategorySchema.parse({ name: 'Bad', icon: 'spaceship' }),
    ).toThrow()
    expect(() =>
      saveCategorySchema.parse({ name: 'Bad URL', imageUrl: 'javascript:alert(1)' }),
    ).toThrow()
  })

  it('validates product HD imageUrl, isFeatured, promoBadge, and nullable originalPrice', () => {
    const validProdUrl =
      '/api/media/merchants/51f1637a-fcfd-42d0-aabf-02264539e275/products/a1b2c3d4-e5f6-4789-abcd-0123456789ef.webp'

    const parsed = saveProductSchema.parse({
      categoryId: '550e8400-e29b-41d4-a716-446655440000',
      name: 'Poulet DG Promo',
      price: 3500,
      imageUrl: validProdUrl,
      isFeatured: true,
      promoBadge: '-20%',
      originalPrice: '4500',
    })
    expect(parsed.imageUrl).toBe(validProdUrl)
    expect(parsed.isFeatured).toBe(true)
    expect(parsed.promoBadge).toBe('-20%')
    expect(parsed.originalPrice).toBe(4500)

    const cleared = saveProductSchema.parse({
      categoryId: '550e8400-e29b-41d4-a716-446655440000',
      name: 'Simple',
      price: 2000,
      originalPrice: '',
    })
    expect(cleared.isFeatured).toBe(false)
    expect(cleared.promoBadge).toBe('')
    expect(cleared.originalPrice).toBeNull()

    expect(() =>
      saveProductSchema.parse({
        categoryId: '550e8400-e29b-41d4-a716-446655440000',
        name: 'TooLongBadge',
        price: 2000,
        promoBadge: 'A'.repeat(25),
      }),
    ).toThrow()

    expect(() =>
      saveProductSchema.parse({
        categoryId: '550e8400-e29b-41d4-a716-446655440000',
        name: 'NegOriginal',
        price: 2000,
        originalPrice: -10,
      }),
    ).toThrow()
  })
})
