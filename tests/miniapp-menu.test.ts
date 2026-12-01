import { describe, expect, it } from 'vitest'
import {
  buildPublicWhatsAppOrderText,
  submitMiniAppCartSchema,
} from '@/lib/miniapp-menu'
import { computeAuthoritativeUnitPrice } from '@/lib/product-options'
import { resolveMenuDeliveryStrategy } from '@/server/bot/client-fsm'

describe('Lot 3b Mini-App Menu & WhatsApp cta_url strategy', () => {
  it('picks the right menu delivery strategy based on env mode, HTTPS URL, and Flow readiness', () => {
    // Auto mode: prefers Mini-App cta_url whenever Meta Flow is draft or absent
    expect(
      resolveMenuDeliveryStrategy({
        menuMode: 'auto',
        hasFlowConfig: true,
        flowMode: 'draft',
        publicHttpsUrl: 'https://demo.ngrok-free.dev',
      }),
    ).toBe('cta_url')

    // Auto mode: uses native Flow only when published
    expect(
      resolveMenuDeliveryStrategy({
        menuMode: 'auto',
        hasFlowConfig: true,
        flowMode: 'published',
        publicHttpsUrl: 'https://demo.ngrok-free.dev',
      }),
    ).toBe('flow')

    // Falls back to list if URL is plain http://localhost and no Flow configured
    expect(
      resolveMenuDeliveryStrategy({
        menuMode: 'auto',
        hasFlowConfig: false,
        flowMode: 'published',
        publicHttpsUrl: null,
      }),
    ).toBe('list')

    // Explicit overrides
    expect(
      resolveMenuDeliveryStrategy({
        menuMode: 'miniapp',
        hasFlowConfig: true,
        flowMode: 'published',
        publicHttpsUrl: 'https://shop.yumika.cm',
      }),
    ).toBe('cta_url')

    expect(
      resolveMenuDeliveryStrategy({
        menuMode: 'list',
        hasFlowConfig: true,
        flowMode: 'published',
        publicHttpsUrl: 'https://shop.yumika.cm',
      }),
    ).toBe('list')
  })

  it('validates Mini-App cart submission payloads strictly', () => {
    const valid = submitMiniAppCartSchema.safeParse({
      slug: 'friends-foos',
      token: 'v1.51f1637a-fcfd-42d0-aabf-02264539e275.237677112233.fr.1900000000.abcdef1234567890abcdef1234567890',
      items: [
        {
          productNumber: 1,
          quantity: 2,
          optionIds: ['opt_plantains'],
          note: 'sans piment',
        },
      ],
    })
    expect(valid.success).toBe(true)

    expect(
      submitMiniAppCartSchema.safeParse({
        slug: 'friends-foos',
        token: 'short',
        items: [],
      }).success,
    ).toBe(false)

    expect(
      submitMiniAppCartSchema.safeParse({
        slug: 'friends-foos',
        token: 'v1.merchant.phone.fr.1900000000.sig',
        items: [{ productNumber: 1, quantity: 99 }],
      }).success,
    ).toBe(false)
  })

  it('formats public WhatsApp share order text cleanly in FR and EN', () => {
    const fr = buildPublicWhatsAppOrderText({
      merchantName: 'Friends Food',
      items: [
        {
          productNumber: 1,
          name: 'Poulet DG',
          quantity: 2,
          optionLabels: ['Plantains frits', 'Sauce BBQ'],
          note: 'sans piment',
        },
      ],
      lang: 'fr',
    })
    expect(fr).toContain('Bonjour Friends Food')
    expect(fr).toContain('- 2x #1 Poulet DG (Plantains frits, Sauce BBQ · Note: sans piment)')

    const en = buildPublicWhatsAppOrderText({
      merchantName: 'Friends Food',
      items: [
        {
          productNumber: 3,
          name: 'Classic Burger',
          quantity: 1,
          optionLabels: [],
        },
      ],
      lang: 'en',
    })
    expect(en).toContain('Hello Friends Food')
    expect(en).toContain('- 1x #3 Classic Burger')
  })

  it('bills strictly from authoritative product price + option deltas, ignoring originalPrice or client pricing fields', () => {
    const dbProduct = {
      price: 3500,
      originalPrice: 5000,
      promoBadge: '-30%',
      options: [
        {
          id: 'grp_acc',
          title: 'Accompagnement',
          required: true,
          choices: [
            { id: 'opt_plantains', label: 'Plantains frits', priceDelta: 500 },
            { id: 'opt_riz', label: 'Riz blanc', priceDelta: 0 },
          ],
        },
      ],
    }

    const billed = computeAuthoritativeUnitPrice(dbProduct, ['opt_plantains'])
    expect(billed.unitPrice).toBe(4000)
    expect(billed.priceDeltaTotal).toBe(500)

    // Client payload cannot smuggle custom price or originalPrice into cart schema
    const parsed = submitMiniAppCartSchema.parse({
      slug: 'friends-food',
      token: 'v1.merchant.phone.fr.1900000000.sig',
      items: [
        {
          productNumber: 1,
          quantity: 2,
          optionIds: ['opt_plantains'],
          unitPrice: 1,
          price: 1,
          originalPrice: 99999,
        },
      ],
    })
    expect(parsed.items[0]).toEqual({
      productNumber: 1,
      quantity: 2,
      optionIds: ['opt_plantains'],
      note: '',
    })
  })
})
