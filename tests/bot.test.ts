import { describe, expect, it } from 'vitest'
import { clampQuantity, formatCartText, formatInvoiceSummary } from '@/server/bot/cart'
import { getCategoryProductsText } from '@/server/bot/catalog'
import { matchPaymentMethodChoice } from '@/server/bot/client-fsm'
import { findDriverByPhone, parseDriverCommand } from '@/server/bot/driver-commands'
import { detectLanguage, formatPrice, isRandomMessage } from '@/server/bot/i18n'
import {
  extractOrderRef,
  isMerchantOwner,
  parseMerchantCommand,
} from '@/server/bot/merchant-commands'
import {
  stripControlTokens,
  transcribeWhatsAppAudio,
  uint8ArrayToBase64,
} from '@/server/providers/ai'

describe('bot i18n helpers', () => {
  it('formats prices with dynamic merchant currency', () => {
    expect(formatPrice(2500, 'FCFA')).toBe('2 500 FCFA')
    expect(formatPrice(12000, 'XAF')).toBe('12 000 XAF')
    expect(formatPrice(50, 'EUR')).toBe('50 EUR')
  })

  it('detects French vs English while preserving fallback on neutral input', () => {
    expect(detectLanguage('Hello, I want to order 2 burgers please', 'fr')).toBe('en')
    expect(detectLanguage('Bonjour, je voudrais voir le menu svp', 'en')).toBe('fr')
    expect(detectLanguage('2', 'en')).toBe('en')
    expect(detectLanguage('677123456', 'fr')).toBe('fr')
  })

  it('identifies random acknowledgements and emojis without flagging real orders', () => {
    expect(isRandomMessage('')).toBe(true)
    expect(isRandomMessage('   ')).toBe(true)
    expect(isRandomMessage('👍🙏')).toBe(true)
    expect(isRandomMessage('ok')).toBe(true)
    expect(isRandomMessage('Merci!')).toBe(true)
    expect(isRandomMessage("d'accord")).toBe(true)
    expect(isRandomMessage('Thanks')).toBe(true)
    expect(isRandomMessage('2 pizzas et 1 jus')).toBe(false)
    expect(isRandomMessage('Quel est le prix du poulet ?')).toBe(false)
  })
})

describe('AI provider pure helpers', () => {
  it('strips leaked control tokens and legacy bracket tags cleanly', () => {
    const raw =
      '<|thought|>thinking<|end|>Bonjour ! [ADD_TO_CART:1:2] Votre article a été ajouté.\n\n\n\nMerci.'
    expect(stripControlTokens(raw)).toBe(
      'thinkingBonjour !  Votre article a été ajouté.\n\nMerci.',
    )

    const withTag = '<|channel|>Bonjour<|message|>2x #1 ajouté ! [SHOW_MENU]'
    expect(stripControlTokens(withTag)).toBe('Bonjour2x #1 ajouté !')

    const withThoughtTag = '<thought>reasoning here</thought>Voici le menu.'
    expect(stripControlTokens(withThoughtTag)).toBe('Voici le menu.')
  })

  it('encodes Uint8Array to base64 accurately even across large buffers', () => {
    const sample = new TextEncoder().encode('Hello WhatsApp Whisper!')
    expect(uint8ArrayToBase64(sample)).toBe(Buffer.from(sample).toString('base64'))

    // Buffer larger than 8192 chunk size
    const large = new Uint8Array(20_000)
    for (let i = 0; i < large.length; i++) large[i] = i % 256
    expect(uint8ArrayToBase64(large)).toBe(Buffer.from(large).toString('base64'))
  })

  it('falls back to @cf/openai/whisper when whisper-large-v3-turbo errors', async () => {
    const calls: Array<{ model: string; input: unknown }> = []
    const mockAi = {
      run: async (model: string, input: unknown) => {
        calls.push({ model, input })
        if (model === '@cf/openai/whisper-large-v3-turbo') {
          throw new Error('internal error')
        }
        return { text: ' Je veux deux poulets DG ' }
      },
    } as unknown as Ai

    const bytes = new Uint8Array([1, 2, 3, 4])
    const text = await transcribeWhatsAppAudio({ aiBinding: mockAi, audioBytes: bytes })

    expect(text).toBe('Je veux deux poulets DG')
    expect(calls.map((c) => c.model)).toEqual([
      '@cf/openai/whisper-large-v3-turbo',
      '@cf/openai/whisper',
    ])
    expect(calls[1]?.input).toEqual({ audio: [1, 2, 3, 4] })
  })
})

describe('merchant commands & strict E.164 matching', () => {
  it('normalizes order references cleanly', () => {
    expect(extractOrderRef('CMD-5')).toBe('CMD-5')
    expect(extractOrderRef('cmd 5')).toBe('CMD-5')
    expect(extractOrderRef('#5')).toBe('CMD-5')
    expect(extractOrderRef('005')).toBe('CMD-5')
    expect(extractOrderRef('abc')).toBeNull()
    expect(extractOrderRef('')).toBeNull()
  })

  it('parses merchant commands accurately and avoids substring bugs', () => {
    expect(parseMerchantCommand('liste')).toEqual({ type: 'list' })
    expect(parseMerchantCommand('prêt 12')).toEqual({ type: 'ready', orderRef: 'CMD-12' })
    expect(parseMerchantCommand('ready CMD-12')).toEqual({ type: 'ready', orderRef: 'CMD-12' })
    expect(parseMerchantCommand('livreur 12 Jean')).toEqual({
      type: 'assign',
      orderRef: 'CMD-12',
      driverQuery: 'Jean',
    })
    expect(parseMerchantCommand('driver CMD-12 2')).toEqual({
      type: 'assign',
      orderRef: 'CMD-12',
      driverQuery: '2',
    })
    expect(parseMerchantCommand('livreur 12 1')).toEqual({
      type: 'assign',
      orderRef: 'CMD-12',
      driverQuery: '1',
    })
    expect(parseMerchantCommand('#client')).toEqual({ type: 'client_mode' })
    expect(parseMerchantCommand('mon webdriver bug')).toEqual({ type: 'unknown' })
  })

  it('matches merchant owner and drivers strictly via E.164', () => {
    expect(isMerchantOwner('237699112233', '+237 699 11 22 33')).toBe(true)
    expect(isMerchantOwner('699112233', '237699112233')).toBe(true)
    expect(isMerchantOwner('237699112234', '237699112233')).toBe(false)
    expect(isMerchantOwner('699112233', null)).toBe(false)

    const drivers = [
      { id: 'd1', name: 'Paul', phone: '237677001122' },
      { id: 'd2', name: 'Marc', phone: '237655443322' },
    ]
    expect(findDriverByPhone('677001122', drivers)?.id).toBe('d1')
    expect(findDriverByPhone('+237655443322', drivers)?.id).toBe('d2')
    expect(findDriverByPhone('77001122', drivers)).toBeNull()
  })
})

describe('driver commands', () => {
  it('parses driver status commands and optional order refs/notes', () => {
    expect(parseDriverCommand('liste')).toEqual({ type: 'list' })
    expect(parseDriverCommand('pris')).toEqual({ type: 'en_route' })
    expect(parseDriverCommand('go CMD-4')).toEqual({ type: 'en_route', orderRef: 'CMD-4' })
    expect(parseDriverCommand('arrivé')).toEqual({ type: 'arrived' })
    expect(parseDriverCommand('ici')).toEqual({ type: 'arrived' })
    expect(parseDriverCommand('livré 4')).toEqual({ type: 'delivered', orderRef: 'CMD-4' })
    expect(parseDriverCommand('problème 4 client absent')).toEqual({
      type: 'problem',
      orderRef: 'CMD-4',
      note: 'client absent',
    })
    expect(parseDriverCommand('mon problème technique')).toEqual({ type: 'unknown' })
  })
})

describe('cart formatting and quantity bounds', () => {
  it('clamps quantities between 1 and 50', () => {
    expect(clampQuantity(0)).toBe(1)
    expect(clampQuantity(-5)).toBe(1)
    expect(clampQuantity(3.8)).toBe(3)
    expect(clampQuantity(120)).toBe(50)
  })

  it('formats cart and invoice totals accurately', () => {
    const items = [
      { id: '1', productNumber: 1, name: 'Poulet DG', nameEn: 'Chicken DG', unitPrice: 4500, quantity: 2 },
    ]
    const cartText = formatCartText(items, 9000, 'FCFA', 'fr')
    expect(cartText).toContain('Poulet DG')
    expect(cartText).toContain('9 000 FCFA')

    const invoiceEn = formatInvoiceSummary({
      items,
      subtotal: 9000,
      deliveryFee: 1000,
      collectionMode: 'delivery',
      paymentMethod: 'mtn',
      address: 'Bonapriso',
      zoneName: 'Bonapriso',
      scheduledFor: 'ASAP',
      hasGps: true,
      currency: 'XAF',
      lang: 'en',
    })
    expect(invoiceEn).toContain('Chicken DG')
    expect(invoiceEn).toContain('10 000 XAF')
    expect(invoiceEn).toContain('MTN MoMo')
    expect(invoiceEn).toContain('Now (ASAP)')
    expect(invoiceEn).toContain('📍 GPS')

    const catMenu = getCategoryProductsText(
      {
        categories: [{ id: 'c1', name: 'Plats', nameEn: 'Dishes', sortOrder: 0 }],
        products: [
          {
            id: 'p1',
            categoryId: 'c1',
            productNumber: 1,
            name: 'Poulet DG',
            nameEn: 'Chicken DG',
            description: 'Plantains et légumes',
            price: 4500,
            sortOrder: 0,
          },
        ],
      },
      'c1',
      'FCFA',
      'fr',
    )
    expect(catMenu).toContain('*Plats*')
    expect(catMenu).toContain('*#1* Poulet DG — 4 500 FCFA')
  })

  it('matches spoken payment methods including Whisper MCN/Mobile Money transcripts', () => {
    const allEnabled = { mtn: true, orange: true, cash: true }
    expect(
      matchPaymentMethodChoice(
        'comme moyen de paiement, je veux mcn mobile money.',
        'Comme moyen de paiement, je veux MCN Mobile Money.',
        allEnabled,
      ),
    ).toBe('mtn')
    expect(
      matchPaymentMethodChoice('je paie par orange money', 'Je paie par Orange Money', allEnabled),
    ).toBe('orange')
    expect(matchPaymentMethodChoice('en espèces', 'En espèces', allEnabled)).toBe('cash')
  })
})
