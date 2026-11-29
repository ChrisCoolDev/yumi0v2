import { describe, expect, it } from 'vitest'
import { parseEnv } from '@/lib/env'
import {
  createFlowToken,
  decryptFlowRequest,
  encryptFlowResponse,
  FlowCryptoError,
  verifyFlowToken,
} from '@/lib/flow-crypto'
import type { ProductOptionGroup } from '@/lib/product-options'
import type { CartSnapshot } from '@/server/bot/cart'
import type { MerchantCatalog } from '@/server/bot/catalog'
import {
  buildCartScreenData,
  buildCategoriesScreenData,
  buildProductDetailScreenData,
  buildProductsScreenData,
  formatCompactFlowPrice,
  getMenuFlowJsonDefinition,
  handleFlowDataExchange,
} from '@/server/providers/whatsapp-flow'

function bytesToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64')
}

function arrayBufferToPem(spkiOrPkcs8: ArrayBuffer, label: string): string {
  const b64 = Buffer.from(spkiOrPkcs8).toString('base64')
  const lines = b64.match(/.{1,64}/g)?.join('\n') ?? b64
  return `-----BEGIN ${label}-----\n${lines}\n-----END ${label}-----`
}

describe('WhatsApp Flow Web Crypto & flow_token', () => {
  it('decrypts an RSA-OAEP + AES-128-GCM Flow request and encrypts response with bit-inverted IV', async () => {
    const keyPair = await crypto.subtle.generateKey(
      {
        name: 'RSA-OAEP',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['encrypt', 'decrypt'],
    )

    const pkcs8 = await crypto.subtle.exportKey('pkcs8', keyPair.privateKey)
    const privateKeyPem = arrayBufferToPem(pkcs8, 'PRIVATE KEY')

    // Simulate Meta encrypting an AES-128 key + Flow JSON payload
    const aesRaw = crypto.getRandomValues(new Uint8Array(16))
    const iv = crypto.getRandomValues(new Uint8Array(16))
    const aesKey = await crypto.subtle.importKey('raw', aesRaw, { name: 'AES-GCM' }, false, [
      'encrypt',
      'decrypt',
    ])

    const plaintext = new TextEncoder().encode(
      JSON.stringify({ version: '3.0', action: 'ping' }),
    )
    const encryptedDataBuf = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, tagLength: 128 },
      aesKey,
      plaintext,
    )
    const encryptedAesBuf = await crypto.subtle.encrypt(
      { name: 'RSA-OAEP' },
      keyPair.publicKey,
      aesRaw,
    )

    const { decryptedBody, aesKeyBytes, initialVector } = await decryptFlowRequest(
      {
        encrypted_aes_key: bytesToBase64(new Uint8Array(encryptedAesBuf)),
        encrypted_flow_data: bytesToBase64(new Uint8Array(encryptedDataBuf)),
        initial_vector: bytesToBase64(iv),
      },
      privateKeyPem,
    )

    expect(decryptedBody).toEqual({ version: '3.0', action: 'ping' })

    // Encrypt response with bit-inverted IV and decrypt as Meta would
    const encryptedResponseB64 = await encryptFlowResponse(
      { data: { status: 'active' } },
      aesKeyBytes,
      initialVector,
    )
    const flippedIv = new Uint8Array(iv.map((b) => b ^ 0xff))
    const responseCipher = Uint8Array.from(Buffer.from(encryptedResponseB64, 'base64'))
    const decryptedResponseBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: flippedIv, tagLength: 128 },
      aesKey,
      responseCipher,
    )

    expect(JSON.parse(new TextDecoder().decode(decryptedResponseBuf))).toEqual({
      data: { status: 'active' },
    })
  })

  it('throws FlowCryptoError (for HTTP 421) when payload is tampered or key fails', async () => {
    await expect(
      decryptFlowRequest(
        {
          encrypted_aes_key: 'invalid',
          encrypted_flow_data: 'invalid',
          initial_vector: 'AAAAAAAAAAAAAAAAAAAAAA==',
        },
        'not-a-valid-key',
      ),
    ).rejects.toBeInstanceOf(FlowCryptoError)
  })

  it('signs and verifies multi-tenant flow_token with expiry and constant-time MAC', async () => {
    const secret = 'test-app-encryption-secret-32chars!!'
    const token = await createFlowToken(
      {
        merchantId: '51f1637a-fcfd-42d0-aabf-02264539e275',
        customerPhone: '237677112233',
        lang: 'fr',
        ttlSeconds: 300,
      },
      secret,
    )

    const verified = await verifyFlowToken(token, secret)
    expect(verified).toEqual({
      merchantId: '51f1637a-fcfd-42d0-aabf-02264539e275',
      customerPhone: '237677112233',
      lang: 'fr',
    })

    // Expired
    const farFuture = Math.floor(Date.now() / 1000) + 7200
    expect(await verifyFlowToken(token, secret, farFuture)).toBeNull()

    // Tampered character
    const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`
    expect(await verifyFlowToken(tampered, secret)).toBeNull()

    // Wrong secret
    expect(await verifyFlowToken(token, 'wrong-secret')).toBeNull()
  })
})

describe('WhatsApp Flow v7.0 definition & dynamic screen builders', () => {
  it('produces valid Flow v7.0 / Data API v3.0 structure with expected screens', () => {
    const flow = getMenuFlowJsonDefinition() as {
      version: string
      data_api_version: string
      routing_model: Record<string, string[]>
      screens: Array<{ id: string; terminal: boolean; layout: { children: Array<{ type: string }> } }>
    }

    expect(flow.version).toBe('7.0')
    expect(flow.data_api_version).toBe('3.0')
    expect(Object.keys(flow.routing_model)).toEqual([
      'CATEGORIES',
      'PRODUCTS',
      'PRODUCT_DETAIL',
      'CART',
    ])

    const byId = new Map(flow.screens.map((s) => [s.id, s]))
    expect(byId.get('CATEGORIES')?.layout.children).toHaveLength(1)
    expect(byId.get('CATEGORIES')?.layout.children[0]?.type).toBe('NavigationList')
    expect(byId.get('PRODUCTS')?.layout.children).toHaveLength(1)
    expect(byId.get('PRODUCTS')?.layout.children[0]?.type).toBe('NavigationList')
    expect(byId.get('CART')?.terminal).toBe(true)
  })

  it('formats compact prices under Meta 10-char limit and builds screen data strictly within bounds', () => {
    expect(formatCompactFlowPrice(3500, 'FCFA')).toBe('3 500 F')
    expect(formatCompactFlowPrice(125000, 'XAF').length).toBeLessThanOrEqual(10)
    expect(formatCompactFlowPrice(2500000, 'FCFA')).toBe('2.5M F')

    const sampleOptions: ProductOptionGroup[] = [
      {
        id: 'g1',
        title: 'Accompagnement très long pour tester la limite',
        required: true,
        choices: [
          { id: 'c1', label: 'Plantains frits', priceDelta: 0 },
          { id: 'c2', label: 'Riz cantonnais maison', priceDelta: 500 },
        ],
      },
    ]

    const catalog: MerchantCatalog = {
      categories: [
        {
          id: 'cat1',
          name: 'Plats camerounais traditionnels extra longs',
          nameEn: null,
          imageThumbBase64: 'AAA',
          sortOrder: 1,
        },
      ],
      products: [
        {
          id: 'p1',
          categoryId: 'cat1',
          productNumber: 1,
          name: 'Poulet DG Royal avec légumes',
          nameEn: null,
          description: 'Poulet fermier, plantains mûrs',
          price: 4500,
          imageThumbBase64: 'BBB',
          options: sampleOptions,
          sortOrder: 1,
        },
      ],
    }

    const cart: CartSnapshot = {
      cartId: 'cart_1',
      items: [
        {
          id: 'ci_1',
          productNumber: 1,
          name: 'Poulet DG',
          nameEn: null,
          unitPrice: 5000,
          quantity: 2,
          selectedOptions: [
            {
              groupId: 'g1',
              groupTitle: 'Accompagnement',
              choiceId: 'c2',
              choiceLabel: 'Riz cantonnais maison',
              priceDelta: 500,
            },
          ],
          note: 'sans piment',
        },
      ],
      subtotal: 10000,
    }

    const catData = buildCategoriesScreenData({
      merchantName: 'Friends Food',
      catalog,
      cart,
      currency: 'FCFA',
      lang: 'fr',
    }) as { items: Array<{ id: string; badge?: string; 'main-content': { title: string } }> }

    expect(catData.items.length).toBeGreaterThanOrEqual(2)
    expect(catData.items[0]?.id).toBe('__cart__')
    expect(catData.items[0]?.badge).toBe('2 produits')
    expect(catData.items.filter((i) => Boolean(i.badge))).toHaveLength(1)
    expect(catData.items[catData.items.length - 1]?.id).toBe('__submit__')
    for (const item of catData.items) {
      expect(item['main-content'].title.length).toBeLessThanOrEqual(30)
    }

    const prodData = buildProductsScreenData({
      category: catalog.categories[0]!,
      products: catalog.products,
      currency: 'FCFA',
      lang: 'fr',
    }) as { items: Array<{ id: string; end?: { title: string } }> }

    expect(prodData.items.length).toBe(2) // 1 product + back button
    expect(prodData.items[0]?.end?.title).toBe('4 500 F')

    const detailData = buildProductDetailScreenData({
      product: catalog.products[0]!,
      currency: 'FCFA',
      lang: 'fr',
    }) as {
      has_opt_1: boolean
      opt_1_choices: Array<{ id: string; title: string }>
      has_image: boolean
    }
    expect(detailData.has_image).toBe(true)
    expect(detailData.has_opt_1).toBe(true)
    expect(detailData.opt_1_choices[1]?.title.length).toBeLessThanOrEqual(30)

    const cartData = buildCartScreenData({ cart, currency: 'FCFA', lang: 'fr' }) as {
      has_items: boolean
      cart_summary: string
      removable_items: Array<{ id: string }>
    }
    expect(cartData.has_items).toBe(true)
    expect(cartData.cart_summary).toContain('sans piment')
    expect(cartData.removable_items[0]?.id).toBe('ci_1')
  })

  it('responds to Meta Flow healthcheck ping directly without DB access', async () => {
    const res = await handleFlowDataExchange({
      db: null,
      appEnv: parseEnv({}),
      decryptedBody: { version: '3.0', action: 'ping' },
    })
    expect(res).toEqual({ data: { status: 'active' } })
  })
})
