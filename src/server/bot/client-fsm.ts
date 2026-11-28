import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import { schema, type Database } from '@/db'
import type { AppEnv } from '@/lib/env'
import { logger } from '@/lib/logger'
import { normalizePhone } from '@/lib/phone'
import { classifyUnexpectedInput, runOrderingAgent } from '../providers/ai'
import {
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
} from './cart'
import {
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
  | { type: 'buttons'; body: string; buttons: InteractiveButton[] }
  | {
      type: 'list'
      body: string
      buttonText: string
      sections: InteractiveListSection[]
    }

export type SessionStep =
  | 'idle'
  | 'awaiting_collection_mode'
  | 'ordering'
  | 'awaiting_confirmation'
  | 'awaiting_payment_method'
  | 'awaiting_phone'
  | 'awaiting_zone'
  | 'awaiting_address'
  | 'awaiting_payment_confirmation'

export interface SessionData {
  collectionMode?: 'delivery' | 'pickup'
  paymentMethod?: 'mtn' | 'orange' | 'cash'
  paymentPhone?: string
  zoneNumber?: number
  zoneName?: string
  deliveryFee?: number
  address?: string
  zonePage?: number
  pendingText?: string
  pendingOrderId?: string
  pendingOrderNumber?: string
  merchantClientMode?: boolean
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

function buildOrderingSystemPrompt(params: {
  tenant: ResolvedWhatsAppTenant
  catalogText: string
  cartText: string
  collectionMode: 'delivery' | 'pickup'
  lang: Lang
}): string {
  const { tenant, catalogText, cartText, collectionMode, lang } = params
  const currency = tenant.merchant.currency

  if (lang === 'en') {
    return [
      `You are the friendly WhatsApp ordering assistant for "${tenant.merchant.name}".`,
      tenant.merchant.description ? `Store info: ${tenant.merchant.description}` : '',
      `Currency: ${currency}. Current order mode: ${collectionMode}.`,
      '',
      'AVAILABLE CATALOG:',
      catalogText,
      '',
      'CURRENT CART:',
      cartText,
      '',
      'RULES:',
      '- Always respond concisely in English, formatted cleanly for WhatsApp.',
      '- Use tools for EVERY cart action: add_to_cart, remove_from_cart, show_menu, proceed_to_checkout, cancel_cart.',
      '- Never invent products or prices; only add products present in AVAILABLE CATALOG by their exact #number.',
      '- When the customer says they are done ordering or want to pay/confirm, call proceed_to_checkout.',
      '- Never output internal tags, raw JSON, or control tokens.',
    ]
      .filter(Boolean)
      .join('\n')
  }

  return [
    `Tu es l'assistant de commande WhatsApp chaleureux et efficace de "${tenant.merchant.name}".`,
    tenant.merchant.description ? `À propos de la boutique : ${tenant.merchant.description}` : '',
    `Devise : ${currency}. Mode choisi : ${collectionMode === 'pickup' ? 'À emporter' : 'Livraison'}.`,
    '',
    'CATALOGUE DISPONIBLE :',
    catalogText,
    '',
    'PANIER ACTUEL :',
    cartText,
    '',
    'RÈGLES :',
    '- Réponds de façon concise et naturelle en français, adaptée à WhatsApp.',
    '- Utilise les outils (function calling) pour TOUTE action panier : add_to_cart, remove_from_cart, show_menu, proceed_to_checkout, cancel_cart.',
    '- Ne devine jamais de prix et n’ajoute que des produits du CATALOGUE DISPONIBLE via leur numéro #N.',
    '- Quand le client veut valider, confirmer ou passer au paiement, appelle proceed_to_checkout.',
    '- N’affiche jamais de balises internes, JSON brut ou tokens techniques.',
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

function buildPaymentMethodReply(
  tenant: ResolvedWhatsAppTenant,
  lang: Lang,
): { reply: BotReply | null; singleMethod?: 'mtn' | 'orange' | 'cash' } {
  const { enabledMethods } = tenant.paymentConfig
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

async function advanceAfterPaymentMethod(params: {
  db: Database
  tenant: ResolvedWhatsAppTenant
  creds: { phoneNumberId: string; accessToken: string; apiVersion?: string }
  customerPhone: string
  customerName: string
  session: ConversationSessionState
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
    session,
    method,
    lang,
    appEnv,
    paymentWorkflow,
  } = params
  const nextData: SessionData = { ...session.data, paymentMethod: method }

  if (method === 'mtn' || method === 'orange') {
    await saveSession(db, tenant.merchant.id, customerPhone, {
      step: 'awaiting_phone',
      greeted: true,
      data: nextData,
    })

    const methodLabel = method === 'mtn' ? 'MTN MoMo' : 'Orange Money'
    return [t(lang, 'askPaymentPhone', { method: methodLabel, phone: customerPhone })]
  }

  return advanceToDeliveryOrFinalize({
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

async function advanceToDeliveryOrFinalize(params: {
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
  const mode = data.collectionMode ?? 'delivery'

  if (mode === 'pickup') {
    return finalizeCheckout({
      db,
      tenant,
      creds,
      customerPhone,
      customerName,
      data: { ...data, deliveryFee: 0 },
      lang,
      appEnv,
      paymentWorkflow,
    })
  }

  if (data.zoneNumber !== undefined && data.address) {
    return finalizeCheckout({
      db,
      tenant,
      creds,
      customerPhone,
      customerName,
      data,
      lang,
      appEnv,
      paymentWorkflow,
    })
  }

  const zones = await loadActiveZones(db, tenant.merchant.id)
  if (zones.length === 0) {
    await saveSession(db, tenant.merchant.id, customerPhone, {
      step: 'awaiting_address',
      greeted: true,
      data: { ...data, deliveryFee: 0 },
    })
    return [t(lang, 'askAddress')]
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
    deliveryFee,
  })

  const invoice = formatInvoiceSummary({
    items: created.items,
    subtotal: created.order.subtotal,
    deliveryFee: created.order.deliveryFee,
    collectionMode,
    paymentMethod,
    address: data.address,
    zoneName: data.zoneName,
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
  session: ConversationSessionState
  userText: string
  lang: Lang
  aiBinding?: Ai
  appEnv: AppEnv
}): Promise<BotReply[]> {
  const { db, tenant, customerPhone, session, userText, lang, aiBinding, appEnv } = params
  const [catalog, cartBefore, history] = await Promise.all([
    loadMerchantCatalog(db, tenant.merchant.id),
    getCartWithItems(db, tenant.merchant.id, customerPhone),
    loadRecentHistory(db, tenant.merchant.id, customerPhone),
  ])

  const systemPrompt = buildOrderingSystemPrompt({
    tenant,
    catalogText: getCompactCatalogForLLM(catalog, tenant.merchant.currency, lang),
    cartText: formatCartText(cartBefore.items, cartBefore.subtotal, tenant.merchant.currency, lang),
    collectionMode: session.data.collectionMode ?? 'delivery',
    lang,
  })

  // Ensure the current message is at the end of history
  const normalizedHistory =
    history.length > 0 && history[history.length - 1]?.content === userText
      ? history
      : [...history, { role: 'user' as const, content: userText }]

  let checkoutRequested = false
  let menuTextToSend: string | null = null
  let cancelledCart = false

  try {
    const aiText = await runOrderingAgent({
      aiBinding,
      appEnv,
      systemPrompt,
      history: normalizedHistory,
      callbacks: {
        addToCart: async (productNumber, quantity) => {
          const res = await addCartItem(db, tenant.merchant.id, customerPhone, productNumber, quantity)
          if (!res.ok) {
            return `Product #${productNumber} was not found or is unavailable.`
          }
          const updated = await getCartWithItems(db, tenant.merchant.id, customerPhone)
          return `Added ${res.itemName} (cart qty: ${res.quantity}). Current subtotal: ${formatPrice(
            updated.subtotal,
            tenant.merchant.currency,
          )}.`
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
          menuTextToSend = getLocalizedCatalogText(
            catalog,
            tenant.merchant.name,
            tenant.merchant.currency,
            lang,
          )
          return 'Menu will be displayed to the customer.'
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
    if (menuTextToSend) {
      replies.push(menuTextToSend)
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

export async function handleClientMessage(params: {
  db: Database
  tenant: ResolvedWhatsAppTenant
  creds: { phoneNumberId: string; accessToken: string; apiVersion?: string }
  message: ParsedWhatsAppMessage
  text: string
  session: ConversationSessionState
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

  // Handle WhatsApp Flow interactive submission if received
  if (message.flowData && Object.keys(message.flowData).length > 0) {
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

  // 2. Active delivery guard when idle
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

    // Greeting & collection mode initialization
    const { allowDelivery, allowPickup } = tenant.paymentConfig
    if (allowDelivery && !allowPickup) {
      await saveSession(db, merchantId, customerPhone, {
        step: 'ordering',
        greeted: true,
        data: { ...session.data, collectionMode: 'delivery' },
      })
      if (isRandomMessage(trimmed)) {
        const catalog = await loadMerchantCatalog(db, merchantId)
        return [
          t(lang, 'askOrderAfterMode', { mode: t(lang, 'btnDelivery') }),
          getLocalizedCatalogText(catalog, tenant.merchant.name, tenant.merchant.currency, lang),
        ]
      }
      return runAiOrderingTurn({
        db,
        tenant,
        customerPhone,
        session: {
          step: 'ordering',
          greeted: true,
          data: { ...session.data, collectionMode: 'delivery' },
        },
        userText: trimmed,
        lang,
        aiBinding,
        appEnv,
      })
    }

    if (allowPickup && !allowDelivery) {
      await saveSession(db, merchantId, customerPhone, {
        step: 'ordering',
        greeted: true,
        data: { ...session.data, collectionMode: 'pickup' },
      })
      if (isRandomMessage(trimmed)) {
        const catalog = await loadMerchantCatalog(db, merchantId)
        return [
          t(lang, 'askOrderAfterMode', { mode: t(lang, 'btnPickup') }),
          getLocalizedCatalogText(catalog, tenant.merchant.name, tenant.merchant.currency, lang),
        ]
      }
      return runAiOrderingTurn({
        db,
        tenant,
        customerPhone,
        session: {
          step: 'ordering',
          greeted: true,
          data: { ...session.data, collectionMode: 'pickup' },
        },
        userText: trimmed,
        lang,
        aiBinding,
        appEnv,
      })
    }

    // Both enabled: prompt collection mode with buttons (saving pending text if user already wrote an order)
    await saveSession(db, merchantId, customerPhone, {
      step: 'awaiting_collection_mode',
      greeted: true,
      data: {
        ...session.data,
        pendingText: !isRandomMessage(trimmed) ? trimmed : undefined,
      },
    })

    return [
      {
        type: 'buttons',
        body: t(lang, 'welcome', {
          name: message.pushName,
          merchant: tenant.merchant.name,
        }),
        buttons: [
          { id: 'mode_delivery', title: t(lang, 'btnDelivery') },
          { id: 'mode_pickup', title: t(lang, 'btnPickup') },
        ],
      },
    ]
  }

  // 3. Awaiting collection mode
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

    const pendingText = session.data.pendingText
    const nextData: SessionData = {
      ...session.data,
      collectionMode: chosenMode,
      pendingText: undefined,
    }
    const nextSession: ConversationSessionState = {
      step: 'ordering',
      greeted: true,
      data: nextData,
    }
    await saveSession(db, merchantId, customerPhone, nextSession)

    if (pendingText) {
      return runAiOrderingTurn({
        db,
        tenant,
        customerPhone,
        session: nextSession,
        userText: pendingText,
        lang,
        aiBinding,
        appEnv,
      })
    }

    const catalog = await loadMerchantCatalog(db, merchantId)
    return [
      t(lang, 'askOrderAfterMode', {
        mode: chosenMode === 'delivery' ? t(lang, 'btnDelivery') : t(lang, 'btnPickup'),
      }),
      getLocalizedCatalogText(catalog, tenant.merchant.name, tenant.merchant.currency, lang),
    ]
  }

  // 4. Ordering step (AI SDK + Tools)
  if (session.step === 'ordering') {
    if (lower === 'valider' || lower === 'confirmer' || lower === 'payer' || lower === 'checkout') {
      return moveToConfirmationStep({ db, tenant, customerPhone, session, lang })
    }
    return runAiOrderingTurn({
      db,
      tenant,
      customerPhone,
      session,
      userText: trimmed,
      lang,
      aiBinding,
      appEnv,
    })
  }

  // 5. Confirmation step
  if (session.step === 'awaiting_confirmation') {
    const choice = message.buttonReply?.id ?? lower

    if (choice === 'btn_confirm' || /^(?:oui|yes|ok|confirmer|confirm|valider)\b/i.test(trimmed)) {
      const paymentPrompt = buildPaymentMethodReply(tenant, lang)
      if (paymentPrompt.singleMethod) {
        return advanceAfterPaymentMethod({
          db,
          tenant,
          creds,
          customerPhone,
          customerName: message.pushName,
          session,
          method: paymentPrompt.singleMethod,
          lang,
          appEnv,
          paymentWorkflow,
        })
      }

      await saveSession(db, merchantId, customerPhone, {
        step: 'awaiting_payment_method',
        greeted: true,
        data: session.data,
      })
      return paymentPrompt.reply ? [paymentPrompt.reply] : []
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

    // Re-prompt buttons
    return moveToConfirmationStep({ db, tenant, customerPhone, session, lang })
  }

  // 6. Payment method step
  if (session.step === 'awaiting_payment_method') {
    const choice = message.buttonReply?.id ?? lower
    const method = matchPaymentMethodChoice(choice, trimmed, tenant.paymentConfig.enabledMethods)

    if (!method) {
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
      const prompt = buildPaymentMethodReply(tenant, lang)
      return prompt.reply ? [t(lang, 'choosePaymentFallback'), prompt.reply] : [t(lang, 'choosePaymentFallback')]
    }

    return advanceAfterPaymentMethod({
      db,
      tenant,
      creds,
      customerPhone,
      customerName: message.pushName,
      session,
      method,
      lang,
      appEnv,
      paymentWorkflow,
    })
  }

  // 7. Mobile Money phone step
  if (session.step === 'awaiting_phone') {
    const normalized =
      lower === 'moi' || lower === 'me'
        ? normalizePhone(customerPhone) ?? customerPhone
        : normalizePhone(trimmed)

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

    return advanceToDeliveryOrFinalize({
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

    return [t(lang, 'askAddress')]
  }

  // 9. Delivery address step
  if (session.step === 'awaiting_address') {
    if (trimmed.length < 3) {
      return [t(lang, 'addressTooShort')]
    }

    return finalizeCheckout({
      db,
      tenant,
      creds,
      customerPhone,
      customerName: message.pushName,
      data: { ...session.data, address: trimmed },
      lang,
      appEnv,
      paymentWorkflow,
    })
  }

  // 10. Awaiting Mobile Money confirmation step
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
