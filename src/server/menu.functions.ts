import { createServerFn } from '@tanstack/react-start'
import { env } from 'cloudflare:workers'
import { and, eq, ne } from 'drizzle-orm'
import { z } from 'zod'
import { createDb, schema } from '@/db'
import { parseEnv } from '@/lib/env'
import { verifyFlowToken } from '@/lib/flow-crypto'
import { submitMiniAppCartSchema } from '@/lib/miniapp-menu'
import { resolveSelectedOptions } from '@/lib/product-options'
import { addCartItem, clearCart, getCartWithItems } from './bot/cart'
import { loadMerchantCatalog } from './bot/catalog'
import { continueCheckoutAfterMenuSelection, loadSession } from './bot/client-fsm'
import { resolveTenantByMerchantId } from './payments/settlement'
import type { WhatsAppCredentials } from './providers/whatsapp'
import { sendBotReplies } from './whatsapp-processor'

export const getPublicMenuFn = createServerFn({ method: 'GET' })
  .validator((input: unknown) =>
    z
      .object({
        slug: z.string().trim().min(1),
        token: z.string().trim().optional().default(''),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const appEnv = parseEnv(env as unknown as Record<string, unknown>)
    if (!appEnv.DATABASE_URL) {
      throw new Error('DATABASE_URL manquant.')
    }
    const db = createDb(appEnv.DATABASE_URL)

    const [merchant] = await db
      .select({
        id: schema.merchants.id,
        slug: schema.merchants.slug,
        name: schema.merchants.name,
        description: schema.merchants.description,
        currency: schema.merchants.currency,
        language: schema.merchants.language,
        isOpen: schema.merchants.isOpen,
        openingHoursText: schema.merchants.openingHoursText,
        coverImageUrl: schema.merchants.coverImageUrl,
        logoImageUrl: schema.merchants.logoImageUrl,
        addressText: schema.merchants.addressText,
        deliveryTimeText: schema.merchants.deliveryTimeText,
      })
      .from(schema.merchants)
      .where(and(eq(schema.merchants.slug, data.slug), ne(schema.merchants.status, 'suspended')))
      .limit(1)

    if (!merchant) {
      throw new Error('Boutique introuvable.')
    }

    const [[wa], catalog] = await Promise.all([
      db
        .select({ displayPhone: schema.whatsappAccounts.displayPhone })
        .from(schema.whatsappAccounts)
        .where(
          and(
            eq(schema.whatsappAccounts.merchantId, merchant.id),
            eq(schema.whatsappAccounts.status, 'active'),
          ),
        )
        .limit(1),
      loadMerchantCatalog(db, merchant.id),
    ])

    let authenticated = false
    let sessionLang: 'fr' | 'en' = merchant.language === 'en' ? 'en' : 'fr'
    let customerName = ''
    let initialCart: Array<{
      productNumber: number
      quantity: number
      optionIds: string[]
      note: string
    }> = []

    if (data.token && appEnv.APP_ENCRYPTION_KEY) {
      const claims = await verifyFlowToken(data.token, appEnv.APP_ENCRYPTION_KEY)
      if (claims && claims.merchantId === merchant.id) {
        authenticated = true
        sessionLang = claims.lang
        const [[cust], cart] = await Promise.all([
          db
            .select({
              pushName: schema.customers.pushName,
              language: schema.customers.language,
            })
            .from(schema.customers)
            .where(
              and(
                eq(schema.customers.merchantId, merchant.id),
                eq(schema.customers.phone, claims.customerPhone),
              ),
            )
            .limit(1),
          getCartWithItems(db, merchant.id, claims.customerPhone),
        ])
        customerName = cust?.pushName ?? ''
        if (cust?.language === 'en' || cust?.language === 'fr') {
          sessionLang = cust.language
        }
        initialCart = cart.items.map((item) => ({
          productNumber: item.productNumber,
          quantity: item.quantity,
          optionIds: (item.selectedOptions ?? []).map((o) => o.choiceId),
          note: item.note ?? '',
        }))
      }
    }

    const countByCat = new Map<string, number>()
    for (const p of catalog.products) {
      countByCat.set(p.categoryId, (countByCat.get(p.categoryId) ?? 0) + 1)
    }

    const visibleCategories = catalog.categories.filter((c) => (countByCat.get(c.id) ?? 0) > 0)

    return {
      brandName: appEnv.PLATFORM_BRAND_NAME || 'Yumika',
      displayPhone: wa?.displayPhone ?? '',
      merchant: {
        slug: merchant.slug,
        name: merchant.name,
        description: merchant.description,
        currency: merchant.currency || 'FCFA',
        language: merchant.language === 'en' ? ('en' as const) : ('fr' as const),
        isOpen: merchant.isOpen,
        openingHoursText: merchant.openingHoursText ?? '',
        coverImageUrl: merchant.coverImageUrl ?? '',
        logoImageUrl: merchant.logoImageUrl ?? '',
        addressText: merchant.addressText ?? '',
        deliveryTimeText: merchant.deliveryTimeText ?? '',
      },
      categories: visibleCategories,
      products: catalog.products,
      session: {
        authenticated,
        lang: sessionLang,
        customerName,
        initialCart,
      },
    }
  })

export const submitMiniAppCartFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => submitMiniAppCartSchema.parse(input))
  .handler(async ({ data }) => {
    const appEnv = parseEnv(env as unknown as Record<string, unknown>)
    if (!appEnv.DATABASE_URL || !appEnv.APP_ENCRYPTION_KEY) {
      throw new Error('Configuration serveur incomplete.')
    }
    const db = createDb(appEnv.DATABASE_URL)

    const [merchant] = await db
      .select()
      .from(schema.merchants)
      .where(and(eq(schema.merchants.slug, data.slug), ne(schema.merchants.status, 'suspended')))
      .limit(1)

    if (!merchant) {
      throw new Error('Boutique introuvable.')
    }
    if (!merchant.isOpen) {
      throw new Error(
        merchant.openingHoursText
          ? `${merchant.name} est actuellement ferme (${merchant.openingHoursText}).`
          : `${merchant.name} est actuellement ferme.`,
      )
    }

    const claims = await verifyFlowToken(data.token, appEnv.APP_ENCRYPTION_KEY)
    if (!claims || claims.merchantId !== merchant.id) {
      throw new Error('Ta session menu a expire. Envoie #menu sur WhatsApp pour recevoir un nouveau lien.')
    }

    const catalog = await loadMerchantCatalog(db, merchant.id)
    const productByNum = new Map(catalog.products.map((p) => [p.productNumber, p]))

    // Validate required options and availability before modifying cart
    for (const item of data.items) {
      const product = productByNum.get(item.productNumber)
      if (!product) {
        throw new Error(`Le produit #${item.productNumber} n'est plus disponible.`)
      }
      const { selected } = resolveSelectedOptions(product.options ?? [], item.optionIds)
      for (const group of product.options ?? []) {
        if (group.required && group.choices.length > 0) {
          const picked = selected.some((s) => s.groupId === group.id)
          if (!picked) {
            throw new Error(`Option obligatoire manquante pour ${product.name} (${group.title}).`)
          }
        }
      }
    }

    // Financial invariant: recompute every price & option delta from Neon DB
    await clearCart(db, merchant.id, claims.customerPhone)
    for (const item of data.items) {
      await addCartItem(db, merchant.id, claims.customerPhone, item.productNumber, item.quantity, {
        optionLabels: item.optionIds,
        note: item.note || null,
      })
    }

    const [tenant, session, [customer], [waAccount], updatedCart] = await Promise.all([
      resolveTenantByMerchantId(db, merchant.id, appEnv.APP_ENCRYPTION_KEY),
      loadSession(db, merchant.id, claims.customerPhone),
      db
        .select()
        .from(schema.customers)
        .where(
          and(
            eq(schema.customers.merchantId, merchant.id),
            eq(schema.customers.phone, claims.customerPhone),
          ),
        )
        .limit(1),
      db
        .select({ displayPhone: schema.whatsappAccounts.displayPhone })
        .from(schema.whatsappAccounts)
        .where(eq(schema.whatsappAccounts.merchantId, merchant.id))
        .limit(1),
      getCartWithItems(db, merchant.id, claims.customerPhone),
    ])

    if (!tenant) {
      throw new Error('Compte WhatsApp du commerce inactif.')
    }

    const lang: 'fr' | 'en' =
      customer?.language === 'en' ? 'en' : customer?.language === 'fr' ? 'fr' : claims.lang

    const creds: WhatsAppCredentials = {
      phoneNumberId: tenant.whatsapp.phoneNumberId,
      accessToken: tenant.whatsapp.accessToken,
      apiVersion: appEnv.WHATSAPP_API_VERSION,
    }

    const replies = await continueCheckoutAfterMenuSelection({
      db,
      tenant,
      creds,
      customerPhone: claims.customerPhone,
      customerName: customer?.pushName || 'Client',
      session,
      customerMemory: customer
        ? {
            lastAddress: customer.lastAddress,
            lastZoneNumber: customer.lastZoneNumber,
            lastZoneName: customer.lastZoneName,
            lastLat: customer.lastLat,
            lastLng: customer.lastLng,
            lastPaymentMethod: customer.lastPaymentMethod,
            lastPaymentPhone: customer.lastPaymentPhone,
            completedOrdersCount: customer.completedOrdersCount,
          }
        : undefined,
      lang,
      appEnv,
      paymentWorkflow: (env as unknown as { PAYMENT_WORKFLOW?: Workflow }).PAYMENT_WORKFLOW,
    })

    await sendBotReplies({
      creds,
      to: claims.customerPhone,
      merchantId: merchant.id,
      replies,
    })

    const assistantContents = replies
      .map((r) => (typeof r === 'string' ? r : r.body))
      .map((c) => c.trim())
      .filter(Boolean)
      .map((content) => ({
        merchantId: merchant.id,
        customerPhone: claims.customerPhone,
        role: 'assistant' as const,
        content,
      }))

    if (assistantContents.length > 0) {
      await db.insert(schema.conversationMessages).values(assistantContents)
    }

    const phoneDigits = (waAccount?.displayPhone ?? '').replace(/\D/g, '')
    const whatsappReturnUrl = phoneDigits.length >= 7 ? `https://wa.me/${phoneDigits}` : 'whatsapp://'

    return {
      ok: true,
      subtotal: updatedCart.subtotal,
      itemsCount: updatedCart.items.reduce((sum, i) => sum + i.quantity, 0),
      whatsappReturnUrl,
    }
  })
