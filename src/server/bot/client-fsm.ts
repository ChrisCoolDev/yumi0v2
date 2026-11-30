import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm'
import { schema, type Database } from '@/db'
import type { AppEnv } from '@/lib/env'
import { createFlowToken } from '@/lib/flow-crypto'
import { logger } from '@/lib/logger'
import { normalizePhone } from '@/lib/phone'
import { formatItemModifiersText } from '@/lib/product-options'
import { classifyUnexpectedInput, runOrderingAgent } from '../providers/ai'
import {
  buildCategoryMenuList,
  buildPaginatedZoneList,
  type InteractiveButton,
  type InteractiveListSection,
  type ParsedWhatsAppMessage,
  type ZoneItem,
} from '../providers/whatsapp'
import type { ResolvedWhatsAppTenant } from '../whatsapp-tenant'
import {
  addCartItem,
  clearCart,
  createOrderFromCart,
  formatCartText,
  formatInvoiceSummary,
  getCartWithItems,
  removeCartItem,
  reorderLastOrderToCart,
} from './cart'
import {
  getCategoryProductsText,
  getCompactCatalogForLLM,
  getLocalizedCatalogText,
  loadMerchantCatalog,
} from './catalog'
import {
  formatPrice,
  isRandomMessage,
  t,
  translateOrderStatus,
  type Lang,
} from './i18n'
import { notifyMerchantNewOrder } from './notifications'
import { initiateMobileMoneyCheckout } from './payment-hook'

export type BotReply =
  | string
  | { type: 'buttons'; body: string; buttons: InteractiveButton[]; footer?: string }
  | {
      type: 'list'
      body: string
      buttonText: string
      sections: InteractiveListSection[]
      footer?: string
    }
  | {
      type: 'cta_url'
      body: string
      displayText: string
      url: string
      footer?: string
      fallbackList?: {
        body: string
        buttonText: string
        sections: InteractiveListSection[]
        footer?: string
      }
    }
  | {
      type: 'flow'
      body: string
      footer?: string
      flowId: string
      flowToken: string
      flowCta: string
      mode?: 'draft' | 'published'
      fallbackCtaUrl?: {
        body: string
        displayText: string
        url: string
        footer?: string
      }
      fallbackList?: {
        body: string
        buttonText: string
        sections: InteractiveListSection[]
        footer?: string
      }
    }

export function resolveMenuDeliveryStrategy(params: {
  menuMode: 'auto' | 'miniapp' | 'flow' | 'list'
  hasFlowConfig: boolean
  flowMode: 'draft' | 'published'
  publicHttpsUrl: string | null
}): 'flow' | 'cta_url' | 'list' {
  const { menuMode, hasFlowConfig, flowMode, publicHttpsUrl } = params
  if (menuMode === 'list') return 'list'
  if (menuMode === 'miniapp') return publicHttpsUrl ? 'cta_url' : 'list'
  if (menuMode === 'flow') {
    if (hasFlowConfig) return 'flow'
    return publicHttpsUrl ? 'cta_url' : 'list'
  }
  // 'auto': use published Meta Flow if explicitly configured & published; otherwise prefer Mini-App CTA
  if (hasFlowConfig && flowMode === 'published') return 'flow'
  if (publicHttpsUrl) return 'cta_url'
  return hasFlowConfig ? 'flow' : 'list'
}

export function extractPublicHttpsBaseUrl(appEnv: AppEnv): string | null {
  const candidate = (appEnv.PUBLIC_APP_URL || appEnv.BETTER_AUTH_URL || '').trim().replace(/\/$/, '')
  if (!candidate.startsWith('https://')) return null
  return candidate
}

async function buildMenuReply(params: {
  tenant: ResolvedWhatsAppTenant
  catalog: Awaited<ReturnType<typeof loadMerchantCatalog>>
  customerPhone: string
  lang: Lang
  appEnv: AppEnv
}): Promise<BotReply> {
  const { tenant, catalog, customerPhone, lang, appEnv } = params
  const brandName = appEnv.PLATFORM_BRAND_NAME || 'Yumika'
  const footer = `powered by ${brandName}`.slice(0, 60)
  const catList = buildCategoryMenuList({
    categories: catalog.categories,
    products: catalog.products,
    merchantName: tenant.merchant.name,
    lang,
    brandName,
  })
  const fallbackList = {
    body: catList.body,
    buttonText: catList.buttonText,
    sections: catList.sections,
    footer: catList.footer,
  }

  const publicHttpsUrl = extractPublicHttpsBaseUrl(appEnv)
  const hasFlowConfig = Boolean(
    tenant.whatsapp.flowId && appEnv.WHATSAPP_FLOW_PRIVATE_KEY && appEnv.APP_ENCRYPTION_KEY,
  )
  const strategy = resolveMenuDeliveryStrategy({
    menuMode: appEnv.WHATSAPP_MENU_MODE,
    hasFlowConfig,
    flowMode: appEnv.WHATSAPP_FLOW_MODE,
    publicHttpsUrl,
  })

  const ctaLabel = lang === 'en' ? 'View menu' : 'Voir le menu'
  const interactiveBody =
    lang === 'en'
      ? `Here is the *${tenant.merchant.name}* menu! Tap below to browse with photos, or write/voice your order directly.`
      : `Voici le menu de *${tenant.merchant.name}* ! Ouvre le menu interactif ci-dessous, ou écris/dicte directement ta commande.`

  let miniAppCta:
    | { body: string; displayText: string; url: string; footer?: string }
    | undefined
  if (publicHttpsUrl && appEnv.APP_ENCRYPTION_KEY) {
    const token = await createFlowToken(
      {
        merchantId: tenant.merchant.id,
        customerPhone,
        lang,
        ttlSeconds: 86_400,
      },
      appEnv.APP_ENCRYPTION_KEY,
    )
    miniAppCta = {
      body: interactiveBody,
      displayText: ctaLabel,
      url: `${publicHttpsUrl}/m/${tenant.merchant.slug}?t=${encodeURIComponent(token)}`,
      footer,
    }
  }

  if (strategy === 'flow' && tenant.whatsapp.flowId && appEnv.APP_ENCRYPTION_KEY) {
    const flowToken = await createFlowToken(
      {
        merchantId: tenant.merchant.id,
        customerPhone,
        lang,
      },
      appEnv.APP_ENCRYPTION_KEY,
    )

    return {
      type: 'flow',
      body: interactiveBody,
      footer,
      flowId: tenant.whatsapp.flowId,
      flowToken,
      flowCta: ctaLabel,
      mode: appEnv.WHATSAPP_FLOW_MODE,
      ...(miniAppCta ? { fallbackCtaUrl: miniAppCta } : {}),
      fallbackList,
    }
  }

  if (strategy === 'cta_url' && miniAppCta) {
    return {
      type: 'cta_url',
      ...miniAppCta,
      fallbackList,
    }
  }

  return {
    type: 'list',
    body: catList.body,
    buttonText: catList.buttonText,
    sections: catList.sections,
    footer: catList.footer,
  }
}

export type SessionStep =
  | 'idle'
  | 'ordering'
  | 'awaiting_confirmation'
  | 'awaiting_collection_mode'
  | 'awaiting_schedule'
  | 'awaiting_schedule_time'
  | 'awaiting_saved_address'
  | 'awaiting_zone'
  | 'awaiting_address'
  | 'awaiting_payment_method'
  | 'awaiting_phone'
  | 'awaiting_payment_confirmation'

export interface SessionData {
  collectionMode?: 'delivery' | 'pickup'
  paymentMethod?: 'mtn' | 'orange' | 'cash'
  paymentPhone?: string
  zoneNumber?: number
  zoneName?: string
  deliveryFee?: number
  address?: string
  deliveryLat?: string
  deliveryLng?: string
  scheduledFor?: string
  zonePage?: number
  pendingText?: string
  pendingOrderId?: string
  pendingOrderNumber?: string
  merchantClientMode?: boolean
}

export interface CustomerMemory {
  lastAddress: string | null
  lastZoneNumber: number | null
  lastZoneName: string | null
  lastLat: string | null
  lastLng: string | null
  lastPaymentMethod: string | null
  lastPaymentPhone: string | null
  completedOrdersCount?: number
}

export interface ConversationSessionState {
  step: SessionStep
  greeted: boolean
  data: SessionData
}

export async function loadSession(
  db: Database,
  merchantId: string,
  customerPhone: string,
): Promise<ConversationSessionState> {
  const [row] = await db
    .select()
    .from(schema.conversationSessions)
    .where(
      and(
        eq(schema.conversationSessions.merchantId, merchantId),
        eq(schema.conversationSessions.customerPhone, customerPhone),
      ),
    )
    .limit(1)

  if (!row) {
    return { step: 'idle', greeted: false, data: {} }
  }

  return {
    step: (row.step as SessionStep) || 'idle',
    greeted: row.greeted,
    data: (row.data as SessionData) ?? {},
  }
}

export async function saveSession(
  db: Database,
  merchantId: string,
  customerPhone: string,
  state: ConversationSessionState,
): Promise<void> {
  await db
    .insert(schema.conversationSessions)
    .values({
      merchantId,
      customerPhone,
      step: state.step,
      greeted: state.greeted,
      data: state.data as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [schema.conversationSessions.merchantId, schema.conversationSessions.customerPhone],
      set: {
        step: state.step,
        greeted: state.greeted,
        data: state.data as Record<string, unknown>,
        updatedAt: new Date(),
      },
    })
}

async function resetOrderingSession(
  db: Database,
  merchantId: string,
  customerPhone: string,
  prevData: SessionData,
): Promise<void> {
  await clearCart(db, merchantId, customerPhone)
  await saveSession(db, merchantId, customerPhone, {
    step: 'idle',
    greeted: false,
    data: prevData.merchantClientMode ? { merchantClientMode: true } : {},
  })
}

async function loadActiveZones(db: Database, merchantId: string): Promise<ZoneItem[]> {
  return db
    .select({
      id: schema.deliveryZones.id,
      zoneNumber: schema.deliveryZones.zoneNumber,
      quarter: schema.deliveryZones.quarter,
      name: schema.deliveryZones.name,
      price: schema.deliveryZones.price,
    })
    .from(schema.deliveryZones)
    .where(and(eq(schema.deliveryZones.merchantId, merchantId), eq(schema.deliveryZones.isActive, true)))
    .orderBy(asc(schema.deliveryZones.sortOrder), asc(schema.deliveryZones.zoneNumber))
}

async function loadRecentHistory(
  db: Database,
  merchantId: string,
  customerPhone: string,
): Promise<Array<{ role: 'user' | 'assistant'; content: string }>> {
  const rows = await db
    .select({
      role: schema.conversationMessages.role,
      content: schema.conversationMessages.content,
    })
    .from(schema.conversationMessages)
    .where(
      and(
        eq(schema.conversationMessages.merchantId, merchantId),
        eq(schema.conversationMessages.customerPhone, customerPhone),
      ),
    )
    .orderBy(desc(schema.conversationMessages.createdAt))
    .limit(10)

  return rows
    .reverse()
    .map((r) => ({
      role: r.role === 'assistant' ? ('assistant' as const) : ('user' as const),
      content: r.content,
    }))
}

async function loadCustomerRecentOrdersText(
  db: Database,
  merchantId: string,
  customerPhone: string,
  currency: string,
): Promise<string> {
  const recentOrders = await db
    .select({
      id: schema.orders.id,
      orderNumber: schema.orders.orderNumber,
      total: schema.orders.total,
    })
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.merchantId, merchantId),
        eq(schema.orders.customerPhone, customerPhone),
        ne(schema.orders.status, 'cancelled'),
      ),
    )
    .orderBy(desc(schema.orders.createdAt))
    .limit(2)

  if (recentOrders.length === 0) return '(Aucune commande précédente)'

  const orderIds = recentOrders.map((o) => o.id)
  const items = await db
    .select({
      orderId: schema.orderItems.orderId,
      name: schema.orderItems.name,
      quantity: schema.orderItems.quantity,
    })
    .from(schema.orderItems)
    .where(inArray(schema.orderItems.orderId, orderIds))

  return recentOrders
    .map((o) => {
      const oItems = items
        .filter((i) => i.orderId === o.id)
        .map((i) => `${i.quantity}x ${i.name}`)
        .join(', ')
      return `- ${o.orderNumber} (${formatPrice(o.total, currency)}): ${oItems || '-'}`
    })
    .join('\n')
}

function buildOrderingSystemPrompt(params: {
  tenant: ResolvedWhatsAppTenant
  customerName: string
  catalogText: string
  cartText: string
  recentOrdersText: string
  collectionMode?: 'delivery' | 'pickup'
  lang: Lang
}): string {
  const { tenant, customerName, catalogText, cartText, recentOrdersText, collectionMode, lang } =
    params
  const currency = tenant.merchant.currency

  if (lang === 'en') {
    return [
      `You are the warm, crisp WhatsApp ordering assistant for "${tenant.merchant.name}".`,
      tenant.merchant.description ? `Store info: ${tenant.merchant.description}` : '',
      `Customer: ${customerName}. Currency: ${currency}.${collectionMode ? ` Selected mode: ${collectionMode}.` : ''}`,
      '',
      'AVAILABLE CATALOG:',
      catalogText,
      '',
      'CURRENT CART:',
      cartText,
      '',
      'RECENT CUSTOMER ORDERS:',
      recentOrdersText,
      '',
      'RULES:',
      '- Keep replies short, natural, friendly and WhatsApp-friendly (1-3 concise sentences max, warm tone).',
      '- Use tools for EVERY cart action: add_to_cart, remove_from_cart, show_menu, reorder_last_order, proceed_to_checkout, cancel_cart.',
      '- If a product has options, pass chosen choices in add_to_cart.optionLabels; if a required option is missing, ask the customer briefly to pick one.',
      '- Pass special kitchen instructions (e.g. "no pepper", "well done") in add_to_cart.note.',
      '- If customer asks for "same as last time", call reorder_last_order.',
      '- Never invent products or prices; only add items from AVAILABLE CATALOG by exact #number.',
      '- Gentle upsell: if the cart has food without a drink/side and a drink/side exists in the catalog, you may suggest AT MOST ONE relevant pairing once after adding items — never repeat or push if they decline.',
      '- When the customer says they are done, want to pay, confirm or checkout, call proceed_to_checkout.',
      '- Never output raw JSON, internal tags, or control tokens.',
    ]
      .filter(Boolean)
      .join('\n')
  }

  return [
    `Tu es l'assistant WhatsApp chaleureux et rapide de "${tenant.merchant.name}".`,
    tenant.merchant.description ? `Boutique : ${tenant.merchant.description}` : '',
    `Client : ${customerName}. Devise : ${currency}.${collectionMode ? ` Mode : ${collectionMode === 'pickup' ? 'À emporter' : 'Livraison'}.` : ''}`,
    '',
    'CATALOGUE DISPONIBLE :',
    catalogText,
    '',
    'PANIER ACTUEL :',
    cartText,
    '',
    'DERNIÈRES COMMANDES DU CLIENT :',
    recentOrdersText,
    '',
    'RÈGLES DE CONVERSATION (style Châtaigne) :',
    '- Parle de façon courte, chaleureuse et naturelle (tutoie naturellement comme sur WhatsApp, 1 à 3 phrases courtes max, avec 1 emoji discret).',
    '- Utilise les outils pour TOUTE action : add_to_cart, remove_from_cart, show_menu, reorder_last_order, proceed_to_checkout, cancel_cart.',
    '- Si un plat a des options, passe les choix du client dans add_to_cart.optionLabels ; si une option obligatoire manque, demande-lui brièvement son choix.',
    '- Passe toute précision cuisine (ex : "sans piment", "bien cuit") dans add_to_cart.note.',
    '- Si le client dit "comme la dernière fois" ou "pareil qu’avant", appelle reorder_last_order.',
    '- Comprends le langage parlé camerounais/français (plantains, miondo, alloco, ndolè, braisé, sans piment...).',
    '- Ne devine jamais de prix et n’ajoute que des articles présents dans CATALOGUE DISPONIBLE via leur numéro #N.',
    '- Suggestion douce (1 seule fois max) : si le client ajoute un plat et n’a pas encore de boisson/accompagnement disponible au menu, tu peux lui en proposer 1 seul brièvement, sans insister s’il passe à la suite.',
    '- Dès que le client veut valider, payer ou terminer, appelle proceed_to_checkout.',
    '- N’affiche jamais de JSON brut ni de balises techniques.',
  ]
    .filter(Boolean)
    .join('\n')
}

export function matchPaymentMethodChoice(
  choice: string,
  trimmed: string,
  enabledMethods: { mtn: boolean; orange: boolean; cash: boolean },
): 'mtn' | 'orange' | 'cash' | null {
  if (enabledMethods.orange && (choice === 'btn_orange' || /\b(?:orange|om)\b/i.test(trimmed))) {
    return 'orange'
  }
  if (
    enabledMethods.mtn &&
    (choice === 'btn_mtn' || /\b(?:mtn|momo|mcn|mobile\s*money)\b/i.test(trimmed))
  ) {
    return 'mtn'
  }
  if (
    enabledMethods.cash &&
    (choice === 'btn_cash' || /\b(?:cash|espece|espèce|espece?s|esp[èe]ces|liquide|livraison)\b/i.test(trimmed))
  ) {
    return 'cash'
  }
  return null
}

export function evaluatePaymentMethods(params: {
  enabledMethods: { mtn: boolean; orange: boolean; cash: boolean }
  total: number
  maxCashOrderAmount: number | null
  requireMomoFirstOrder: boolean
  completedOrdersCount: number
  currency: string
  lang: Lang
}): {
  effectiveMethods: { mtn: boolean; orange: boolean; cash: boolean }
  cashRestrictionReason: string | null
} {
  const {
    enabledMethods,
    total,
    maxCashOrderAmount,
    requireMomoFirstOrder,
    completedOrdersCount,
    currency,
    lang,
  } = params

  const effectiveMethods = { ...enabledMethods }
  const hasMobileMoney = enabledMethods.mtn || enabledMethods.orange

  if (!enabledMethods.cash || !hasMobileMoney) {
    return { effectiveMethods, cashRestrictionReason: null }
  }

  if (requireMomoFirstOrder && completedOrdersCount === 0) {
    effectiveMethods.cash = false
    return {
      effectiveMethods,
      cashRestrictionReason: t(lang, 'cashRestrictedFirstOrder'),
    }
  }

  if (maxCashOrderAmount !== null && maxCashOrderAmount > 0 && total > maxCashOrderAmount) {
    effectiveMethods.cash = false
    return {
      effectiveMethods,
      cashRestrictionReason: t(lang, 'cashRestrictedMaxAmount', {
        limit: formatPrice(maxCashOrderAmount, currency),
      }),
    }
  }

  return { effectiveMethods, cashRestrictionReason: null }
}

function buildPaymentMethodReply(
  enabledMethods: { mtn: boolean; orange: boolean; cash: boolean },
  lang: Lang,
): { reply: BotReply | null; singleMethod?: 'mtn' | 'orange' | 'cash' } {
  const buttons: InteractiveButton[] = []
  const enabledList: Array<'mtn' | 'orange' | 'cash'> = []

  if (enabledMethods.mtn) {
    buttons.push({ id: 'btn_mtn', title: t(lang, 'btnMtn') })
    enabledList.push('mtn')
  }
  if (enabledMethods.orange) {
    buttons.push({ id: 'btn_orange', title: t(lang, 'btnOrange') })
    enabledList.push('orange')
  }
  if (enabledMethods.cash) {
    buttons.push({ id: 'btn_cash', title: t(lang, 'btnCash') })
    enabledList.push('cash')
  }

  if (enabledList.length === 0) {
    return { reply: null, singleMethod: 'cash' }
  }

  if (enabledList.length === 1) {
    return { reply: null, singleMethod: enabledList[0] }
  }

  return {
    reply: {
      type: 'buttons',
      body: t(lang, 'choosePayment'),
      buttons,
    },
  }
}

async function moveToConfirmationStep(params: {
  db: Database
  tenant: ResolvedWhatsAppTenant
  customerPhone: string
  session: ConversationSessionState
  lang: Lang
}): Promise<BotReply[]> {
  const { db, tenant, customerPhone, session, lang } = params
  const cart = await getCartWithItems(db, tenant.merchant.id, customerPhone)
  if (cart.items.length === 0) {
    return [t(lang, 'cartEmpty')]
  }

  const mode = session.data.collectionMode ?? 'delivery'
  const summary = formatInvoiceSummary({
    items: cart.items,
    subtotal: cart.subtotal,
    deliveryFee: session.data.deliveryFee ?? 0,
    collectionMode: mode,
    scheduledFor: session.data.scheduledFor,
    hasGps: Boolean(session.data.deliveryLat && session.data.deliveryLng),
    currency: tenant.merchant.currency,
    lang,
  })

  await saveSession(db, tenant.merchant.id, customerPhone, {
    step: 'awaiting_confirmation',
    greeted: true,
    data: session.data,
  })

  return [
    summary,
    {
      type: 'buttons',
      body: t(lang, 'confirmBody'),
      buttons: [
        { id: 'btn_confirm', title: t(lang, 'btnConfirm') },
        { id: 'btn_modify', title: t(lang, 'btnModify') },
        { id: 'btn_cancel', title: t(lang, 'btnCancel') },
      ],
    },
  ]
}

async function promptDeliveryZoneOrAddress(params: {
  db: Database
  tenant: ResolvedWhatsAppTenant
  customerPhone: string
  data: SessionData
  lang: Lang
}): Promise<BotReply[]> {
  const { db, tenant, customerPhone, data, lang } = params
  const zones = await loadActiveZones(db, tenant.merchant.id)
  if (zones.length === 0) {
    await saveSession(db, tenant.merchant.id, customerPhone, {
      step: 'awaiting_address',
      greeted: true,
      data: { ...data, deliveryFee: 0 },
    })
    return [t(lang, 'askAddressOrGps')]
  }

  const page = buildPaginatedZoneList(zones, data.zonePage ?? 0, lang, tenant.merchant.currency)
  await saveSession(db, tenant.merchant.id, customerPhone, {
    step: 'awaiting_zone',
    greeted: true,
    data: { ...data, zonePage: page.page },
  })

  return [
    {
      type: 'list',
      body: page.body,
      buttonText: page.buttonText,
      sections: page.sections,
    },
  ]
}

async function promptOrAutoAdvancePayment(params: {
  db: Database
  tenant: ResolvedWhatsAppTenant
  creds: { phoneNumberId: string; accessToken: string; apiVersion?: string }
  customerPhone: string
  customerName: string
  data: SessionData
  customerMemory?: CustomerMemory
  lang: Lang
  appEnv: AppEnv
  paymentWorkflow?: Workflow
}): Promise<BotReply[]> {
  const {
    db,
    tenant,
    creds,
    customerPhone,
    customerName,
    data,
    customerMemory,
    lang,
    appEnv,
    paymentWorkflow,
  } = params

  const cart = await getCartWithItems(db, tenant.merchant.id, customerPhone)
  const effectiveDeliveryFee = data.collectionMode === 'delivery' ? (data.deliveryFee ?? 0) : 0
  const total = cart.subtotal + effectiveDeliveryFee

  const { effectiveMethods, cashRestrictionReason } = evaluatePaymentMethods({
    enabledMethods: tenant.paymentConfig.enabledMethods,
    total,
    maxCashOrderAmount: tenant.merchant.maxCashOrderAmount,
    requireMomoFirstOrder: tenant.merchant.requireMomoFirstOrder,
    completedOrdersCount: customerMemory?.completedOrdersCount ?? 0,
    currency: tenant.merchant.currency,
    lang,
  })

  const paymentPrompt = buildPaymentMethodReply(effectiveMethods, lang)
  if (paymentPrompt.singleMethod) {
    const replies = await advanceAfterPaymentMethod({
      db,
      tenant,
      creds,
      customerPhone,
      customerName,
      data,
      customerMemory,
      method: paymentPrompt.singleMethod,
      lang,
      appEnv,
      paymentWorkflow,
    })
    return cashRestrictionReason ? [cashRestrictionReason, ...replies] : replies
  }

  await saveSession(db, tenant.merchant.id, customerPhone, {
    step: 'awaiting_payment_method',
    greeted: true,
    data,
  })
  if (!paymentPrompt.reply) return []
  if (cashRestrictionReason && typeof paymentPrompt.reply !== 'string') {
    return [
      {
        ...paymentPrompt.reply,
        body: `${cashRestrictionReason}\n\n${paymentPrompt.reply.body}`,
      },
    ]
  }
  return [paymentPrompt.reply]
}

async function advanceToAddressOrPayment(params: {
  db: Database
  tenant: ResolvedWhatsAppTenant
  creds: { phoneNumberId: string; accessToken: string; apiVersion?: string }
  customerPhone: string
  customerName: string
  data: SessionData
  customerMemory?: CustomerMemory
  lang: Lang
  appEnv: AppEnv
  paymentWorkflow?: Workflow
}): Promise<BotReply[]> {
  const {
    db,
    tenant,
    creds,
    customerPhone,
    customerName,
    data,
    customerMemory,
    lang,
    appEnv,
    paymentWorkflow,
  } = params

  if (data.collectionMode === 'pickup') {
    return promptOrAutoAdvancePayment({
      db,
      tenant,
      creds,
      customerPhone,
      customerName,
      data: { ...data, deliveryFee: 0 },
      customerMemory,
      lang,
      appEnv,
      paymentWorkflow,
    })
  }

  if (data.address) {
    return promptOrAutoAdvancePayment({
      db,
      tenant,
      creds,
      customerPhone,
      customerName,
      data,
      customerMemory,
      lang,
      appEnv,
      paymentWorkflow,
    })
  }

  if (customerMemory?.lastAddress) {
    await saveSession(db, tenant.merchant.id, customerPhone, {
      step: 'awaiting_saved_address',
      greeted: true,
      data,
    })
    const displayAddr = customerMemory.lastZoneName
      ? `${customerMemory.lastZoneName} — ${customerMemory.lastAddress}`
      : customerMemory.lastAddress
    return [
      {
        type: 'buttons',
        body: t(lang, 'askSavedAddress', { address: displayAddr }),
        buttons: [
          { id: 'addr_reuse', title: t(lang, 'btnSameAddress') },
          { id: 'addr_new', title: t(lang, 'btnNewAddress') },
        ],
      },
    ]
  }

  return promptDeliveryZoneOrAddress({
    db,
    tenant,
    customerPhone,
    data,
    lang,
  })
}

async function advanceToScheduleOrAddress(params: {
  db: Database
  tenant: ResolvedWhatsAppTenant
  creds: { phoneNumberId: string; accessToken: string; apiVersion?: string }
  customerPhone: string
  customerName: string
  data: SessionData
  customerMemory?: CustomerMemory
  lang: Lang
  appEnv: AppEnv
  paymentWorkflow?: Workflow
}): Promise<BotReply[]> {
  const { db, tenant, customerPhone, data, lang } = params
  if (data.scheduledFor) {
    return advanceToAddressOrPayment(params)
  }

  await saveSession(db, tenant.merchant.id, customerPhone, {
    step: 'awaiting_schedule',
    greeted: true,
    data,
  })

  return [
    {
      type: 'buttons',
      body: t(lang, 'askSchedule'),
      buttons: [
        { id: 'sched_asap', title: t(lang, 'btnAsap') },
        { id: 'sched_later', title: t(lang, 'btnLater') },
      ],
    },
  ]
}

async function advanceAfterPaymentMethod(params: {
  db: Database
  tenant: ResolvedWhatsAppTenant
  creds: { phoneNumberId: string; accessToken: string; apiVersion?: string }
  customerPhone: string
  customerName: string
  data: SessionData
  customerMemory?: CustomerMemory
  method: 'mtn' | 'orange' | 'cash'
  lang: Lang
  appEnv: AppEnv
  paymentWorkflow?: Workflow
}): Promise<BotReply[]> {
  const {
    db,
    tenant,
    creds,
    customerPhone,
    customerName,
    data,
    customerMemory,
    method,
    lang,
    appEnv,
    paymentWorkflow,
  } = params
  const nextData: SessionData = { ...data, paymentMethod: method }

  if (method === 'mtn' || method === 'orange') {
    await saveSession(db, tenant.merchant.id, customerPhone, {
      step: 'awaiting_phone',
      greeted: true,
      data: nextData,
    })

    const methodLabel = method === 'mtn' ? 'MTN MoMo' : 'Orange Money'
    const savedPhone = customerMemory?.lastPaymentPhone

    if (savedPhone) {
      const buttons: InteractiveButton[] = [
        { id: 'btn_use_saved_phone', title: t(lang, 'btnUseSavedPhone') },
      ]
      if (savedPhone !== customerPhone) {
        buttons.push({ id: 'btn_use_wa_phone', title: t(lang, 'btnUseWaPhone') })
      }
      return [
        {
          type: 'buttons',
          body: `${t(lang, 'askSavedPhone', { method: methodLabel, phone: savedPhone })}\n_${t(
            lang,
            'askPaymentPhone',
            { method: methodLabel, phone: customerPhone },
          )}_`,
          buttons,
        },
      ]
    }

    return [t(lang, 'askPaymentPhone', { method: methodLabel, phone: customerPhone })]
  }

  return finalizeCheckout({
    db,
    tenant,
    creds,
    customerPhone,
    customerName,
    data: nextData,
    lang,
    appEnv,
    paymentWorkflow,
  })
}

async function finalizeCheckout(params: {
  db: Database
  tenant: ResolvedWhatsAppTenant
  creds: { phoneNumberId: string; accessToken: string; apiVersion?: string }
  customerPhone: string
  customerName: string
  data: SessionData
  lang: Lang
  appEnv: AppEnv
  paymentWorkflow?: Workflow
}): Promise<BotReply[]> {
  const { db, tenant, creds, customerPhone, customerName, data, lang, appEnv, paymentWorkflow } =
    params
  const collectionMode = data.collectionMode ?? 'delivery'
  const paymentMethod = data.paymentMethod ?? 'cash'
  const deliveryFee = collectionMode === 'delivery' ? (data.deliveryFee ?? 0) : 0

  const created = await createOrderFromCart(db, {
    tenant,
    customerPhone,
    customerName,
    collectionMode,
    paymentMethod,
    paymentPhone: data.paymentPhone ?? customerPhone,
    address: data.address,
    deliveryLat: data.deliveryLat ?? null,
    deliveryLng: data.deliveryLng ?? null,
    scheduledFor: data.scheduledFor ?? 'ASAP',
    deliveryFee,
  })

  // Persist customer preferences & address memory for 1-click future orders
  await db
    .update(schema.customers)
    .set({
      ...(collectionMode === 'delivery' && data.address ? { lastAddress: data.address } : {}),
      ...(collectionMode === 'delivery' && data.zoneNumber !== undefined
        ? { lastZoneNumber: data.zoneNumber }
        : {}),
      ...(collectionMode === 'delivery' && data.zoneName ? { lastZoneName: data.zoneName } : {}),
      ...(collectionMode === 'delivery' && data.deliveryLat
        ? { lastLat: data.deliveryLat, lastLng: data.deliveryLng ?? null }
        : {}),
      lastPaymentMethod: paymentMethod,
      ...(paymentMethod !== 'cash'
        ? { lastPaymentPhone: data.paymentPhone ?? customerPhone }
        : {}),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.customers.merchantId, tenant.merchant.id),
        eq(schema.customers.phone, customerPhone),
      ),
    )

  const invoice = formatInvoiceSummary({
    items: created.items,
    subtotal: created.order.subtotal,
    deliveryFee: created.order.deliveryFee,
    collectionMode,
    paymentMethod,
    address: data.address,
    zoneName: data.zoneName,
    scheduledFor: data.scheduledFor,
    hasGps: Boolean(data.deliveryLat && data.deliveryLng),
    currency: tenant.merchant.currency,
    lang,
  })

  if (paymentMethod === 'cash') {
    await saveSession(db, tenant.merchant.id, customerPhone, {
      step: 'idle',
      greeted: false,
      data: data.merchantClientMode ? { merchantClientMode: true } : {},
    })

    await notifyMerchantNewOrder(creds, tenant, created.order, created.items)

    return [
      t(lang, 'cashOrderConfirmed', {
        orderNumber: created.order.orderNumber,
        invoice,
      }),
    ]
  }

  const hookResult = await initiateMobileMoneyCheckout({
    db,
    appEnv,
    paymentWorkflow,
    merchantId: tenant.merchant.id,
    merchantName: tenant.merchant.name,
    orderId: created.order.id,
    orderNumber: created.order.orderNumber,
    total: created.order.total,
    currency: tenant.merchant.currency,
    paymentMethod,
    paymentPhone: data.paymentPhone ?? customerPhone,
    customerPhone,
    lang,
  })

  if (hookResult.initiated) {
    await saveSession(db, tenant.merchant.id, customerPhone, {
      step: 'awaiting_payment_confirmation',
      greeted: true,
      data: {
        ...(data.merchantClientMode ? { merchantClientMode: true } : {}),
        pendingOrderId: created.order.id,
        pendingOrderNumber: created.order.orderNumber,
        paymentMethod,
        paymentPhone: data.paymentPhone ?? customerPhone,
      },
    })
  } else {
    await saveSession(db, tenant.merchant.id, customerPhone, {
      step: 'idle',
      greeted: false,
      data: data.merchantClientMode ? { merchantClientMode: true } : {},
    })
  }

  return [invoice, hookResult.message]
}

async function runAiOrderingTurn(params: {
  db: Database
  tenant: ResolvedWhatsAppTenant
  customerPhone: string
  customerName: string
  session: ConversationSessionState
  userText: string
  lang: Lang
  aiBinding?: Ai
  appEnv: AppEnv
}): Promise<BotReply[]> {
  const { db, tenant, customerPhone, customerName, session, userText, lang, aiBinding, appEnv } =
    params
  const [catalog, cartBefore, history, recentOrdersText] = await Promise.all([
    loadMerchantCatalog(db, tenant.merchant.id),
    getCartWithItems(db, tenant.merchant.id, customerPhone),
    loadRecentHistory(db, tenant.merchant.id, customerPhone),
    loadCustomerRecentOrdersText(db, tenant.merchant.id, customerPhone, tenant.merchant.currency),
  ])

  const systemPrompt = buildOrderingSystemPrompt({
    tenant,
    customerName,
    catalogText: getCompactCatalogForLLM(catalog, tenant.merchant.currency, lang),
    cartText: formatCartText(cartBefore.items, cartBefore.subtotal, tenant.merchant.currency, lang),
    recentOrdersText,
    collectionMode: session.data.collectionMode,
    lang,
  })

  const normalizedHistory =
    history.length > 0 && history[history.length - 1]?.content === userText
      ? history
      : [...history, { role: 'user' as const, content: userText }]

  let checkoutRequested = false
  let menuReplyToSend: BotReply | null = null
  let cancelledCart = false

  try {
    const aiText = await runOrderingAgent({
      aiBinding,
      appEnv,
      systemPrompt,
      history: normalizedHistory,
      callbacks: {
        addToCart: async (productNumber, quantity, optionLabels, note) => {
          const res = await addCartItem(
            db,
            tenant.merchant.id,
            customerPhone,
            productNumber,
            quantity,
            { optionLabels, note },
          )
          if (!res.ok) {
            return `Product #${productNumber} was not found or is unavailable.`
          }
          const updated = await getCartWithItems(db, tenant.merchant.id, customerPhone)
          const optSummary =
            res.selectedOptions.length > 0
              ? ` [${res.selectedOptions.map((o) => o.choiceLabel).join(', ')}]`
              : ''
          const noteSummary = res.note ? ` (note: ${res.note})` : ''
          return `Added ${res.itemName}${optSummary}${noteSummary} (cart qty: ${res.quantity}, unit: ${formatPrice(
            res.unitPrice,
            tenant.merchant.currency,
          )}). Current subtotal: ${formatPrice(updated.subtotal, tenant.merchant.currency)}.`
        },
        removeFromCart: async (productNumber) => {
          const res = await removeCartItem(db, tenant.merchant.id, customerPhone, productNumber)
          if (!res.ok) {
            return `Product #${productNumber} is not in the cart.`
          }
          const updated = await getCartWithItems(db, tenant.merchant.id, customerPhone)
          return `Removed product #${productNumber}. Current subtotal: ${formatPrice(
            updated.subtotal,
            tenant.merchant.currency,
          )}.`
        },
        showMenu: async () => {
          if (catalog.products.length === 0) {
            menuReplyToSend = t(lang, 'menuEmpty', { merchant: tenant.merchant.name })
          } else {
            menuReplyToSend = await buildMenuReply({
              tenant,
              catalog,
              customerPhone,
              lang,
              appEnv,
            })
          }
          return 'Menu will be displayed to the customer.'
        },
        reorderLastOrder: async () => {
          const res = await reorderLastOrderToCart(db, tenant.merchant.id, customerPhone)
          if (!res.ok) {
            return res.reason === 'no_previous_order'
              ? 'Customer has no previous order yet.'
              : 'Items from the previous order are no longer available.'
          }
          return `Reordered ${res.addedCount} item(s) from ${res.orderNumber}. Current subtotal: ${formatPrice(
            res.subtotal,
            tenant.merchant.currency,
          )}.`
        },
        proceedToCheckout: async () => {
          const current = await getCartWithItems(db, tenant.merchant.id, customerPhone)
          if (current.items.length === 0) {
            return 'Cannot proceed to checkout because the cart is empty.'
          }
          checkoutRequested = true
          return 'Proceeding to checkout confirmation.'
        },
        cancelCart: async () => {
          cancelledCart = true
          await resetOrderingSession(db, tenant.merchant.id, customerPhone, session.data)
          return 'Cart cleared and session reset.'
        },
      },
    })

    if (cancelledCart) {
      return [t(lang, 'cartCleared')]
    }

    if (checkoutRequested) {
      return moveToConfirmationStep({ db, tenant, customerPhone, session, lang })
    }

    const replies: BotReply[] = []
    if (menuReplyToSend) {
      replies.push(menuReplyToSend)
    }
    if (aiText) {
      replies.push(aiText)
    }
    if (replies.length === 0) {
      replies.push(t(lang, 'aiFallback'))
    }
    return replies
  } catch (error) {
    logger.warn('Ordering AI agent fallback triggered', {
      merchantId: tenant.merchant.id,
      error: error instanceof Error ? error.message : String(error),
    })
    return [t(lang, 'aiFallback')]
  }
}

export async function continueCheckoutAfterMenuSelection(params: {
  db: Database
  tenant: ResolvedWhatsAppTenant
  creds: { phoneNumberId: string; accessToken: string; apiVersion?: string }
  customerPhone: string
  customerName: string
  session: ConversationSessionState
  customerMemory?: CustomerMemory
  lang: Lang
  appEnv: AppEnv
  paymentWorkflow?: Workflow
}): Promise<BotReply[]> {
  const {
    db,
    tenant,
    creds,
    customerPhone,
    customerName,
    session,
    customerMemory,
    lang,
    appEnv,
    paymentWorkflow,
  } = params
  const merchantId = tenant.merchant.id

  const cart = await getCartWithItems(db, merchantId, customerPhone)
  if (cart.items.length === 0) {
    return [t(lang, 'cartEmpty')]
  }

  const itemsDesc = cart.items
    .map((item) => {
      const mods = formatItemModifiersText(item.selectedOptions, item.note, lang)
      const modSuffix = mods ? ` (${mods})` : ''
      return `• *${item.quantity}x* ${item.name}${modSuffix}`
    })
    .join('\n')

  const selectionBubble =
    lang === 'en'
      ? `Great choices! Here is your order (*${formatPrice(
          cart.subtotal,
          tenant.merchant.currency,
        )}*):\n${itemsDesc}`
      : `Super choix ! Voici ta sélection (*${formatPrice(
          cart.subtotal,
          tenant.merchant.currency,
        )}*) :\n${itemsDesc}`

  const { allowDelivery, allowPickup } = tenant.paymentConfig
  let chosenMode = session.data.collectionMode
  if (!chosenMode) {
    if (allowDelivery && !allowPickup) chosenMode = 'delivery'
    else if (allowPickup && !allowDelivery) chosenMode = 'pickup'
  }

  if (!chosenMode) {
    await saveSession(db, merchantId, customerPhone, {
      step: 'awaiting_collection_mode',
      greeted: true,
      data: session.data,
    })
    return [
      selectionBubble,
      {
        type: 'buttons',
        body: t(lang, 'askCollectionAfterBasket'),
        buttons: [
          { id: 'mode_delivery', title: t(lang, 'btnDelivery') },
          { id: 'mode_pickup', title: t(lang, 'btnPickup') },
        ],
      },
    ]
  }

  const nextReplies = await advanceToScheduleOrAddress({
    db,
    tenant,
    creds,
    customerPhone,
    customerName,
    data: { ...session.data, collectionMode: chosenMode },
    customerMemory,
    lang,
    appEnv,
    paymentWorkflow,
  })
  return [selectionBubble, ...nextReplies]
}

export async function handleClientMessage(params: {
  db: Database
  tenant: ResolvedWhatsAppTenant
  creds: { phoneNumberId: string; accessToken: string; apiVersion?: string }
  message: ParsedWhatsAppMessage
  text: string
  session: ConversationSessionState
  customerMemory?: CustomerMemory
  lang: Lang
  aiBinding?: Ai
  appEnv: AppEnv
  paymentWorkflow?: Workflow
}): Promise<BotReply[]> {
  const {
    db,
    tenant,
    creds,
    message,
    text,
    session,
    customerMemory,
    lang,
    aiBinding,
    appEnv,
    paymentWorkflow,
  } = params
  const merchantId = tenant.merchant.id
  const customerPhone = message.from
  const trimmed = text.trim()
  const lower = trimmed.toLowerCase()

  // 1. Global diagnostic & utility hash commands
  if (lower === '#id' || lower === '#me') {
    return [`Ton identifiant WhatsApp :\n*+${customerPhone}*`]
  }

  if (lower === '#ping') {
    return [`OK — ${tenant.merchant.name} (/${tenant.merchant.slug})`]
  }

  if (lower === '#aide' || lower === '#help') {
    return [t(lang, 'helpText')]
  }

  if (lower === '#menu' || lower === '#catalogue' || lower === '#catalog' || lower === '#carte') {
    const catalog = await loadMerchantCatalog(db, merchantId)
    return [getLocalizedCatalogText(catalog, tenant.merchant.name, tenant.merchant.currency, lang)]
  }

  if (lower === '#panier' || lower === '#cart') {
    const cart = await getCartWithItems(db, merchantId, customerPhone)
    if (cart.items.length === 0) {
      return [t(lang, 'cartEmpty')]
    }
    return [formatCartText(cart.items, cart.subtotal, tenant.merchant.currency, lang)]
  }

  if (
    lower === '#vider' ||
    lower === '#clear' ||
    lower === '#reset' ||
    lower === '#annuler' ||
    lower === '#cancel'
  ) {
    if (session.step === 'awaiting_payment_confirmation' && session.data.pendingOrderId) {
      const updated = await db
        .update(schema.orders)
        .set({ status: 'cancelled', updatedAt: new Date() })
        .where(
          and(
            eq(schema.orders.id, session.data.pendingOrderId),
            eq(schema.orders.status, 'awaiting_payment'),
          ),
        )
        .returning({ orderNumber: schema.orders.orderNumber })

      await resetOrderingSession(db, merchantId, customerPhone, session.data)
      if (updated[0]) {
        return [t(lang, 'orderCancelled', { orderNumber: updated[0].orderNumber })]
      }
      return [t(lang, 'noActiveOrderToCancel')]
    }

    await resetOrderingSession(db, merchantId, customerPhone, session.data)
    return [t(lang, 'cartCleared')]
  }

  // Active order status lookup allowed even if the store closed meanwhile
  if (session.step === 'idle' && /^(?:statut|status|suivi|ou est|où est|ma commande)\b/i.test(trimmed)) {
    const [activeOrder] = await db
      .select()
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.merchantId, merchantId),
          eq(schema.orders.customerPhone, customerPhone),
          inArray(schema.orders.status, [
            'awaiting_payment',
            'confirmed',
            'preparing',
            'ready',
            'delivering',
          ]),
        ),
      )
      .orderBy(desc(schema.orders.createdAt))
      .limit(1)

    if (activeOrder) {
      return [
        t(lang, 'activeOrderStatus', {
          orderNumber: activeOrder.orderNumber,
          status: translateOrderStatus(activeOrder.status, lang),
          total: formatPrice(activeOrder.total, tenant.merchant.currency),
        }),
      ]
    }
  }

  // Store closed guard: pause new order intake while keeping #id/#ping/#aide/#annuler/status above
  if (!tenant.merchant.isOpen) {
    const hours = tenant.merchant.openingHoursText?.trim()
    return [
      hours
        ? t(lang, 'storeClosedWithHours', { merchant: tenant.merchant.name, hours })
        : t(lang, 'storeClosed', { merchant: tenant.merchant.name }),
    ]
  }

  // Handle category selection tap anytime during idle or ordering
  const selectedId = message.listReply?.id ?? ''
  if (selectedId.startsWith('cat_') && (session.step === 'idle' || session.step === 'ordering')) {
    if (session.step === 'idle') {
      await saveSession(db, merchantId, customerPhone, {
        step: 'ordering',
        greeted: true,
        data: session.data,
      })
    }
    const catalog = await loadMerchantCatalog(db, merchantId)
    if (selectedId === 'cat_all') {
      return [getLocalizedCatalogText(catalog, tenant.merchant.name, tenant.merchant.currency, lang)]
    }
    const categoryId = selectedId.slice('cat_'.length)
    return [getCategoryProductsText(catalog, categoryId, tenant.merchant.currency, lang)]
  }

  // Handle WhatsApp Flow interactive submission if received
  if (message.flowData && Object.keys(message.flowData).length > 0) {
    if (
      message.flowData.action === 'checkout' ||
      typeof message.flowData.flow_token === 'string'
    ) {
      return continueCheckoutAfterMenuSelection({
        db,
        tenant,
        creds,
        customerPhone,
        customerName: message.pushName,
        session,
        customerMemory,
        lang,
        appEnv,
        paymentWorkflow,
      })
    }

    const flowZone = message.flowData.zone_number
    const flowAddress = message.flowData.address
    if (typeof flowAddress === 'string' && flowAddress.trim().length >= 3) {
      const nextData: SessionData = {
        ...session.data,
        address: flowAddress.trim(),
        ...(typeof flowZone === 'number' ? { zoneNumber: flowZone } : {}),
      }
      return finalizeCheckout({
        db,
        tenant,
        creds,
        customerPhone,
        customerName: message.pushName,
        data: nextData,
        lang,
        appEnv,
        paymentWorkflow,
      })
    }
  }

  // 2. Idle state — Châtaigne-style zero-friction entry
  if (session.step === 'idle') {
    const [activeOrder] = await db
      .select()
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.merchantId, merchantId),
          eq(schema.orders.customerPhone, customerPhone),
          inArray(schema.orders.status, [
            'awaiting_payment',
            'confirmed',
            'preparing',
            'ready',
            'delivering',
          ]),
        ),
      )
      .orderBy(desc(schema.orders.createdAt))
      .limit(1)

    if (activeOrder) {
      if (isRandomMessage(trimmed)) {
        return [
          t(lang, 'activeOrderAck', {
            orderNumber: activeOrder.orderNumber,
            status: translateOrderStatus(activeOrder.status, lang),
          }),
        ]
      }
      if (/^(?:statut|status|suivi|ou est|où est|ma commande)\b/i.test(trimmed)) {
        return [
          t(lang, 'activeOrderStatus', {
            orderNumber: activeOrder.orderNumber,
            status: translateOrderStatus(activeOrder.status, lang),
            total: formatPrice(activeOrder.total, tenant.merchant.currency),
          }),
        ]
      }
    }

    const { allowDelivery, allowPickup } = tenant.paymentConfig
    const autoMode =
      allowDelivery && !allowPickup
        ? ('delivery' as const)
        : allowPickup && !allowDelivery
          ? ('pickup' as const)
          : undefined

    const nextSession: ConversationSessionState = {
      step: 'ordering',
      greeted: true,
      data: {
        ...session.data,
        ...(autoMode ? { collectionMode: autoMode } : {}),
      },
    }
    await saveSession(db, merchantId, customerPhone, nextSession)

    // Simple greeting -> 2 short light bubbles + interactive category menu list
    if (isRandomMessage(trimmed)) {
      const catalog = await loadMerchantCatalog(db, merchantId)
      const greetBubble = t(lang, 'welcomeLight', {
        name: message.pushName,
        merchant: tenant.merchant.name,
      })

      if (catalog.products.length === 0) {
        return [greetBubble, t(lang, 'menuEmpty', { merchant: tenant.merchant.name })]
      }

      const menuReply = await buildMenuReply({
        tenant,
        catalog,
        customerPhone,
        lang,
        appEnv,
      })
      return [greetBubble, menuReply]
    }

    // Customer already typed or spoke an order -> go straight to AI ordering!
    return runAiOrderingTurn({
      db,
      tenant,
      customerPhone,
      customerName: message.pushName,
      session: nextSession,
      userText: trimmed,
      lang,
      aiBinding,
      appEnv,
    })
  }

  // 3. Ordering step (AI SDK + Tools)
  if (session.step === 'ordering') {
    if (lower === 'valider' || lower === 'confirmer' || lower === 'payer' || lower === 'checkout') {
      return moveToConfirmationStep({ db, tenant, customerPhone, session, lang })
    }
    return runAiOrderingTurn({
      db,
      tenant,
      customerPhone,
      customerName: message.pushName,
      session,
      userText: trimmed,
      lang,
      aiBinding,
      appEnv,
    })
  }

  // 4. Confirmation step
  if (session.step === 'awaiting_confirmation') {
    const choice = message.buttonReply?.id ?? lower

    if (choice === 'btn_confirm' || /^(?:oui|yes|ok|confirmer|confirm|valider)\b/i.test(trimmed)) {
      const { allowDelivery, allowPickup } = tenant.paymentConfig
      let chosenMode = session.data.collectionMode
      if (!chosenMode) {
        if (allowDelivery && !allowPickup) chosenMode = 'delivery'
        else if (allowPickup && !allowDelivery) chosenMode = 'pickup'
      }

      if (!chosenMode) {
        await saveSession(db, merchantId, customerPhone, {
          step: 'awaiting_collection_mode',
          greeted: true,
          data: session.data,
        })
        return [
          {
            type: 'buttons',
            body: t(lang, 'askCollectionAfterBasket'),
            buttons: [
              { id: 'mode_delivery', title: t(lang, 'btnDelivery') },
              { id: 'mode_pickup', title: t(lang, 'btnPickup') },
            ],
          },
        ]
      }

      return advanceToScheduleOrAddress({
        db,
        tenant,
        creds,
        customerPhone,
        customerName: message.pushName,
        data: { ...session.data, collectionMode: chosenMode },
        customerMemory,
        lang,
        appEnv,
        paymentWorkflow,
      })
    }

    if (choice === 'btn_modify' || /^(?:modifier|modify|changer|change)\b/i.test(trimmed)) {
      await saveSession(db, merchantId, customerPhone, {
        step: 'ordering',
        greeted: true,
        data: session.data,
      })
      return [t(lang, 'modifyPrompt')]
    }

    if (choice === 'btn_cancel' || /^(?:annuler|cancel|non|no)\b/i.test(trimmed)) {
      await resetOrderingSession(db, merchantId, customerPhone, session.data)
      return [t(lang, 'cartCleared')]
    }

    return moveToConfirmationStep({ db, tenant, customerPhone, session, lang })
  }

  // 5. Collection mode step (asked post-basket only when both Delivery & Pickup are enabled)
  if (session.step === 'awaiting_collection_mode') {
    const buttonId = message.buttonReply?.id ?? lower
    let chosenMode: 'delivery' | 'pickup' | null = null

    if (
      buttonId === 'mode_delivery' ||
      lower === '1' ||
      /\b(?:livraison|delivery|livrer)\b/i.test(trimmed)
    ) {
      chosenMode = 'delivery'
    } else if (
      buttonId === 'mode_pickup' ||
      lower === '2' ||
      /\b(?:emporter|pickup|retrait|sur place)\b/i.test(trimmed)
    ) {
      chosenMode = 'pickup'
    }

    if (!chosenMode) {
      const intent = await classifyUnexpectedInput({
        aiBinding,
        appEnv,
        step: 'awaiting_collection_mode',
        userMessage: trimmed,
        lang,
      })
      if (intent === 'CANCEL') {
        await resetOrderingSession(db, merchantId, customerPhone, session.data)
        return [t(lang, 'cartCleared')]
      }
      return [t(lang, 'askModeFallback')]
    }

    return advanceToScheduleOrAddress({
      db,
      tenant,
      creds,
      customerPhone,
      customerName: message.pushName,
      data: { ...session.data, collectionMode: chosenMode },
      customerMemory,
      lang,
      appEnv,
      paymentWorkflow,
    })
  }

  // 6. Schedule step (ASAP vs Later)
  if (session.step === 'awaiting_schedule') {
    const choice = message.buttonReply?.id ?? lower

    if (
      choice === 'sched_asap' ||
      /\b(?:maintenant|asap|tout de suite|vite|now|imm[eé]diatement)\b/i.test(trimmed)
    ) {
      return advanceToAddressOrPayment({
        db,
        tenant,
        creds,
        customerPhone,
        customerName: message.pushName,
        data: { ...session.data, scheduledFor: 'ASAP' },
        customerMemory,
        lang,
        appEnv,
        paymentWorkflow,
      })
    }

    if (choice === 'sched_later' || /\b(?:plus tard|later|demain|heure)\b/i.test(trimmed)) {
      await saveSession(db, merchantId, customerPhone, {
        step: 'awaiting_schedule_time',
        greeted: true,
        data: session.data,
      })
      return [t(lang, 'askScheduleTime')]
    }

    // If customer directly replied with a time like "14h30" or "dans 1h"
    if (/\d/.test(trimmed)) {
      return advanceToAddressOrPayment({
        db,
        tenant,
        creds,
        customerPhone,
        customerName: message.pushName,
        data: { ...session.data, scheduledFor: trimmed },
        customerMemory,
        lang,
        appEnv,
        paymentWorkflow,
      })
    }

    return [
      {
        type: 'buttons',
        body: t(lang, 'askSchedule'),
        buttons: [
          { id: 'sched_asap', title: t(lang, 'btnAsap') },
          { id: 'sched_later', title: t(lang, 'btnLater') },
        ],
      },
    ]
  }

  if (session.step === 'awaiting_schedule_time') {
    if (trimmed.length < 2) {
      return [t(lang, 'scheduleTooShort')]
    }

    return advanceToAddressOrPayment({
      db,
      tenant,
      creds,
      customerPhone,
      customerName: message.pushName,
      data: { ...session.data, scheduledFor: trimmed },
      customerMemory,
      lang,
      appEnv,
      paymentWorkflow,
    })
  }

  // 7. Saved address 1-click reuse step
  if (session.step === 'awaiting_saved_address') {
    const choice = message.buttonReply?.id ?? lower

    if (
      (choice === 'addr_reuse' || /^(?:oui|yes|ok|m[eê]me|same)\b/i.test(trimmed)) &&
      customerMemory?.lastAddress
    ) {
      const zones = await loadActiveZones(db, merchantId)
      const matchedZone =
        customerMemory.lastZoneNumber !== null
          ? zones.find((z) => z.zoneNumber === customerMemory.lastZoneNumber)
          : undefined

      return promptOrAutoAdvancePayment({
        db,
        tenant,
        creds,
        customerPhone,
        customerName: message.pushName,
        data: {
          ...session.data,
          address: customerMemory.lastAddress,
          zoneNumber: matchedZone?.zoneNumber ?? customerMemory.lastZoneNumber ?? undefined,
          zoneName: matchedZone?.name ?? customerMemory.lastZoneName ?? undefined,
          deliveryFee: matchedZone?.price ?? 0,
          deliveryLat: customerMemory.lastLat ?? undefined,
          deliveryLng: customerMemory.lastLng ?? undefined,
        },
        customerMemory,
        lang,
        appEnv,
        paymentWorkflow,
      })
    }

    return promptDeliveryZoneOrAddress({
      db,
      tenant,
      customerPhone,
      data: session.data,
      lang,
    })
  }

  // 8. Delivery zone step (paginated Meta list)
  if (session.step === 'awaiting_zone') {
    const zones = await loadActiveZones(db, merchantId)
    const selectionId = message.listReply?.id ?? trimmed

    const pageMatch = selectionId.match(/^zone_page_(\d+)$/)
    if (pageMatch?.[1]) {
      const nextPage = Number.parseInt(pageMatch[1], 10)
      const list = buildPaginatedZoneList(zones, nextPage, lang, tenant.merchant.currency)
      await saveSession(db, merchantId, customerPhone, {
        step: 'awaiting_zone',
        greeted: true,
        data: { ...session.data, zonePage: list.page },
      })
      return [
        {
          type: 'list',
          body: list.body,
          buttonText: list.buttonText,
          sections: list.sections,
        },
      ]
    }

    let selectedZone: ZoneItem | undefined
    const idMatch = selectionId.match(/^zone_(\d+)$/)
    if (idMatch?.[1]) {
      const num = Number.parseInt(idMatch[1], 10)
      selectedZone = zones.find((z) => z.zoneNumber === num)
    } else if (/^\d+$/.test(trimmed)) {
      const num = Number.parseInt(trimmed, 10)
      selectedZone = zones.find((z) => z.zoneNumber === num)
    } else {
      const q = lower
      selectedZone = zones.find((z) => z.name.toLowerCase().includes(q))
    }

    if (!selectedZone) {
      const intent = await classifyUnexpectedInput({
        aiBinding,
        appEnv,
        step: 'awaiting_zone',
        userMessage: trimmed,
        lang,
      })
      if (intent === 'CANCEL') {
        await resetOrderingSession(db, merchantId, customerPhone, session.data)
        return [t(lang, 'cartCleared')]
      }

      const list = buildPaginatedZoneList(
        zones,
        session.data.zonePage ?? 0,
        lang,
        tenant.merchant.currency,
      )
      return [
        {
          type: 'list',
          body: list.body,
          buttonText: list.buttonText,
          sections: list.sections,
        },
      ]
    }

    await saveSession(db, merchantId, customerPhone, {
      step: 'awaiting_address',
      greeted: true,
      data: {
        ...session.data,
        zoneNumber: selectedZone.zoneNumber,
        zoneName: selectedZone.name,
        deliveryFee: selectedZone.price,
      },
    })

    return [t(lang, 'askAddressOrGps')]
  }

  // 9. Delivery address / WhatsApp GPS location step
  if (session.step === 'awaiting_address') {
    if (message.type === 'location' && message.location) {
      const locLabel =
        [message.location.name, message.location.address].filter(Boolean).join(' — ') ||
        session.data.zoneName ||
        'Position GPS WhatsApp'

      return promptOrAutoAdvancePayment({
        db,
        tenant,
        creds,
        customerPhone,
        customerName: message.pushName,
        data: {
          ...session.data,
          address: locLabel,
          deliveryLat: String(message.location.latitude),
          deliveryLng: String(message.location.longitude),
        },
        customerMemory,
        lang,
        appEnv,
        paymentWorkflow,
      })
    }

    if (trimmed.length < 3) {
      return [t(lang, 'addressTooShort')]
    }

    return promptOrAutoAdvancePayment({
      db,
      tenant,
      creds,
      customerPhone,
      customerName: message.pushName,
      data: { ...session.data, address: trimmed },
      customerMemory,
      lang,
      appEnv,
      paymentWorkflow,
    })
  }

  // 10. Payment method step
  if (session.step === 'awaiting_payment_method') {
    const choice = message.buttonReply?.id ?? lower
    const cart = await getCartWithItems(db, merchantId, customerPhone)
    const effectiveDeliveryFee =
      session.data.collectionMode === 'delivery' ? (session.data.deliveryFee ?? 0) : 0
    const total = cart.subtotal + effectiveDeliveryFee

    const { effectiveMethods, cashRestrictionReason } = evaluatePaymentMethods({
      enabledMethods: tenant.paymentConfig.enabledMethods,
      total,
      maxCashOrderAmount: tenant.merchant.maxCashOrderAmount,
      requireMomoFirstOrder: tenant.merchant.requireMomoFirstOrder,
      completedOrdersCount: customerMemory?.completedOrdersCount ?? 0,
      currency: tenant.merchant.currency,
      lang,
    })

    const method = matchPaymentMethodChoice(choice, trimmed, effectiveMethods)

    if (!method) {
      const prompt = buildPaymentMethodReply(effectiveMethods, lang)
      const triedCash =
        choice === 'btn_cash' ||
        /\b(?:cash|espece|espèce|espece?s|esp[èe]ces|liquide)\b/i.test(trimmed)

      if (triedCash && cashRestrictionReason) {
        return prompt.reply ? [cashRestrictionReason, prompt.reply] : [cashRestrictionReason]
      }

      const intent = await classifyUnexpectedInput({
        aiBinding,
        appEnv,
        step: 'awaiting_payment_method',
        userMessage: trimmed,
        lang,
      })
      if (intent === 'CANCEL') {
        await resetOrderingSession(db, merchantId, customerPhone, session.data)
        return [t(lang, 'cartCleared')]
      }
      return prompt.reply ? [t(lang, 'choosePaymentFallback'), prompt.reply] : [t(lang, 'choosePaymentFallback')]
    }

    return advanceAfterPaymentMethod({
      db,
      tenant,
      creds,
      customerPhone,
      customerName: message.pushName,
      data: session.data,
      customerMemory,
      method,
      lang,
      appEnv,
      paymentWorkflow,
    })
  }

  // 11. Mobile Money phone step (supports saved phone button + WhatsApp button + typed/spoken number)
  if (session.step === 'awaiting_phone') {
    const choice = message.buttonReply?.id ?? lower
    let normalized: string | null = null

    if (choice === 'btn_use_saved_phone' && customerMemory?.lastPaymentPhone) {
      normalized = customerMemory.lastPaymentPhone
    } else if (choice === 'btn_use_wa_phone' || lower === 'moi' || lower === 'me') {
      normalized = normalizePhone(customerPhone) ?? customerPhone
    } else {
      normalized = normalizePhone(trimmed)
    }

    if (!normalized) {
      const intent = await classifyUnexpectedInput({
        aiBinding,
        appEnv,
        step: 'awaiting_phone',
        userMessage: trimmed,
        lang,
      })
      if (intent === 'CANCEL') {
        await resetOrderingSession(db, merchantId, customerPhone, session.data)
        return [t(lang, 'cartCleared')]
      }
      return [t(lang, 'invalidPhone')]
    }

    return finalizeCheckout({
      db,
      tenant,
      creds,
      customerPhone,
      customerName: message.pushName,
      data: { ...session.data, paymentPhone: normalized },
      lang,
      appEnv,
      paymentWorkflow,
    })
  }

  // 12. Awaiting Mobile Money confirmation step
  if (session.step === 'awaiting_payment_confirmation') {
    if (/^(?:annuler|cancel|stop)\b/i.test(trimmed) && session.data.pendingOrderId) {
      const updated = await db
        .update(schema.orders)
        .set({ status: 'cancelled', updatedAt: new Date() })
        .where(
          and(
            eq(schema.orders.id, session.data.pendingOrderId),
            eq(schema.orders.status, 'awaiting_payment'),
          ),
        )
        .returning({ orderNumber: schema.orders.orderNumber })

      await resetOrderingSession(db, merchantId, customerPhone, session.data)
      if (updated[0]) {
        return [t(lang, 'orderCancelled', { orderNumber: updated[0].orderNumber })]
      }
      return [
        t(lang, 'cannotCancelConfirmed', {
          orderNumber: session.data.pendingOrderNumber ?? '',
        }),
      ]
    }

    return [
      lang === 'en'
        ? `Order *${session.data.pendingOrderNumber ?? ''}* is awaiting Mobile Money payment. Reply *#cancel* to cancel it.`
        : `La commande *${session.data.pendingOrderNumber ?? ''}* est en attente de paiement Mobile Money. Répondez *#annuler* pour l'annuler.`,
    ]
  }

  return [t(lang, 'aiFallback')]
}
