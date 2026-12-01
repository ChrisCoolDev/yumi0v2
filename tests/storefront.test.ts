import { describe, expect, it } from 'vitest'
import {
  canQuickAddProduct,
  CATEGORY_ICON_KEYS,
  CATEGORY_VISUAL_REGISTRY,
  getFeaturedProducts,
  getPromoPriceDisplay,
  resolveCategoryVisual,
  resolveProductImageSrc,
} from '@/lib/storefront'

const VALID_R2_CAT_URL =
  '/api/media/merchants/51f1637a-fcfd-42d0-aabf-02264539e275/categories/a1b2c3d4-e5f6-4789-abcd-0123456789ef.webp'

describe('Storefront Domain Helpers', () => {
  it('resolves Category Visual priority strictly: imageUrl > curated icon > legacy thumb > default dish', () => {
    expect(CATEGORY_ICON_KEYS).toContain('burger')
    expect(CATEGORY_VISUAL_REGISTRY.burger.emoji).toBeTruthy()

    // 1. R2/HTTPS imageUrl takes highest priority even when icon and thumb exist
    expect(
      resolveCategoryVisual({
        imageUrl: VALID_R2_CAT_URL,
        icon: 'burger',
        imageThumbBase64: '/9j/4AAQSkZJRg==',
      }),
    ).toEqual({
      kind: 'image',
      src: VALID_R2_CAT_URL,
    })

    // 2. Curated icon takes priority over legacy Base64 thumbnail
    expect(
      resolveCategoryVisual({
        imageUrl: null,
        icon: 'grill',
        imageThumbBase64: '/9j/4AAQSkZJRg==',
      }),
    ).toEqual({
      kind: 'icon',
      iconKey: 'grill',
      emoji: CATEGORY_VISUAL_REGISTRY.grill.emoji,
    })

    // 3. Legacy Base64 thumbnail used if no imageUrl and no valid icon
    expect(
      resolveCategoryVisual({
        imageUrl: '',
        icon: 'unknown-icon',
        imageThumbBase64: '/9j/4AAQSkZJRg==',
      }),
    ).toEqual({
      kind: 'image',
      src: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    })

    // 4. Default 'dish' fallback when nothing is configured
    expect(
      resolveCategoryVisual({
        imageUrl: null,
        icon: null,
        imageThumbBase64: null,
      }),
    ).toEqual({
      kind: 'icon',
      iconKey: 'dish',
      emoji: CATEGORY_VISUAL_REGISTRY.dish.emoji,
    })
  })

  it('filters featured products, resolves HD product images, and formats promo discounts', () => {
    const items = [
      { id: '1', name: 'Normal', isFeatured: false },
      { id: '2', name: 'Promo', isFeatured: true },
      { id: '3', name: 'Classic', isFeatured: false },
      { id: '4', name: 'Best', isFeatured: true },
    ]
    expect(getFeaturedProducts(items).map((p) => p.id)).toEqual(['2', '4'])

    const r2ProductImg =
      '/api/media/merchants/51f1637a-fcfd-42d0-aabf-02264539e275/products/a1b2c3d4-e5f6-4789-abcd-0123456789ef.webp'
    expect(
      resolveProductImageSrc({ imageUrl: r2ProductImg, imageThumbBase64: 'AAA' }),
    ).toBe(r2ProductImg)
    expect(resolveProductImageSrc({ imageUrl: null, imageThumbBase64: 'AAA' })).toBe(
      'data:image/jpeg;base64,AAA',
    )
    expect(resolveProductImageSrc({ imageUrl: '', imageThumbBase64: '' })).toBeNull()

    // Shows discount ONLY when originalPrice strictly exceeds current selling price
    expect(getPromoPriceDisplay(3500, 4500)).toEqual({
      hasDiscount: true,
      originalPrice: 4500,
      discountPercent: 22,
    })
    expect(getPromoPriceDisplay(3500, 3500)).toEqual({
      hasDiscount: false,
      originalPrice: null,
      discountPercent: null,
    })
    expect(getPromoPriceDisplay(3500, 3000)).toEqual({
      hasDiscount: false,
      originalPrice: null,
      discountPercent: null,
    })
    expect(getPromoPriceDisplay(3500, null)).toEqual({
      hasDiscount: false,
      originalPrice: null,
      discountPercent: null,
    })
  })

  it('determines quick-add eligibility strictly from required option groups with choices', () => {
    expect(canQuickAddProduct({})).toBe(true)
    expect(canQuickAddProduct({ options: [] })).toBe(true)
    expect(
      canQuickAddProduct({
        options: [
          {
            id: 'opt_sauce',
            title: 'Sauce',
            required: false,
            choices: [{ id: 'c1', label: 'Piment', priceDelta: 0 }],
          },
        ],
      }),
    ).toBe(true)

    expect(
      canQuickAddProduct({
        options: [
          {
            id: 'opt_empty',
            title: 'Vide',
            required: true,
            choices: [],
          },
        ],
      }),
    ).toBe(true)

    expect(
      canQuickAddProduct({
        options: [
          {
            id: 'opt_acc',
            title: 'Accompagnement',
            required: true,
            choices: [{ id: 'c_riz', label: 'Riz', priceDelta: 0 }],
          },
        ],
      }),
    ).toBe(false)
  })
})
