import { describe, expect, it } from 'vitest'
import {
  CATEGORY_ICON_KEYS,
  CATEGORY_VISUAL_REGISTRY,
  resolveCategoryVisual,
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
})
