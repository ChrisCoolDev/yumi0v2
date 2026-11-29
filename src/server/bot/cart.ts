import { and, asc, desc, eq, ne, sql } from 'drizzle-orm'
import { schema, type Database } from '@/db'
import {
  computeItemSignature,
  formatItemModifiersText,
  resolveSelectedOptions,
  type SelectedOption,
} from '@/lib/product-options'
import type { ResolvedWhatsAppTenant } from '../whatsapp-tenant'
import { findActiveProductByNumber } from './catalog'
import { formatPrice, type Lang } from './i18n'

export interface CartItemRow {
  id: string
  productNumber: number
  name: string
  nameEn: string | null
  unitPrice: number
  quantity: number
  selectedOptions?: SelectedOption[]
  note?: string | null
}

export interface CartSnapshot {
  cartId: string
  items: CartItemRow[]
  subtotal: number
}

const MAX_ITEM_QTY = 50

export function clampQuantity(qty: number): number {
  if (!Number.isFinite(qty)) return 1
  return Math.max(1, Math.min(MAX_ITEM_QTY, Math.trunc(qty)))
}

export async function getOrCreateCart(
  db: Database,
  merchantId: string,
  customerPhone: string,
): Promise<string> {
  await db
    .insert(schema.carts)
    .values({ merchantId, customerPhone })
    .onConflictDoNothing({
      target: [schema.carts.merchantId, schema.carts.customerPhone],
    })

  const [cart] = await db
    .select({ id: schema.carts.id })
    .from(schema.carts)
    .where(
      and(
        eq(schema.carts.merchantId, merchantId),
        eq(schema.carts.customerPhone, customerPhone),
      ),
    )
    .limit(1)

  if (!cart) {
    throw new Error('Failed to load or initialize customer cart')
  }

  return cart.id
}

export async function getCartWithItems(
  db: Database,
  merchantId: string,
  customerPhone: string,
): Promise<CartSnapshot> {
  const cartId = await getOrCreateCart(db, merchantId, customerPhone)

  const items = await db
    .select({
      id: schema.cartItems.id,
      productNumber: schema.cartItems.productNumber,
      name: schema.cartItems.name,
      nameEn: schema.cartItems.nameEn,
      unitPrice: schema.cartItems.unitPrice,
      quantity: schema.cartItems.quantity,
      selectedOptions: schema.cartItems.selectedOptions,
      note: schema.cartItems.note,
    })
    .from(schema.cartItems)
    .where(eq(schema.cartItems.cartId, cartId))
    .orderBy(asc(schema.cartItems.productNumber), asc(schema.cartItems.createdAt))

  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
  return { cartId, items, subtotal }
}

export async function addCartItem(
  db: Database,
  merchantId: string,
  customerPhone: string,
  productNumber: number,
  requestedQuantity: number,
  extra?: {
    optionLabels?: string[]
    selectedOptions?: SelectedOption[]
    note?: string | null
  },
): Promise<
  | {
      ok: true
      itemName: string
      quantity: number
      unitPrice: number
      selectedOptions: SelectedOption[]
      note: string | null
    }
  | { ok: false; reason: 'not_found' }
> {
  const product = await findActiveProductByNumber(db, merchantId, productNumber)
  if (!product) {
    return { ok: false, reason: 'not_found' }
  }

  const cartId = await getOrCreateCart(db, merchantId, customerPhone)
  const addQty = clampQuantity(requestedQuantity)

  // Always recompute option deltas from the authoritative product definition in DB
  const requestedTokens = [
    ...(extra?.optionLabels ?? []),
    ...(extra?.selectedOptions?.map((o) => o.choiceId) ?? []),
  ]
  const { selected, priceDeltaTotal } = resolveSelectedOptions(
    product.options ?? [],
    requestedTokens,
  )
  const cleanNote = extra?.note?.trim().slice(0, 160) || null
  const itemSignature = computeItemSignature(selected, cleanNote)
  const unitPrice = Math.max(0, product.price + priceDeltaTotal)

  const [existing] = await db
    .select({
      id: schema.cartItems.id,
      quantity: schema.cartItems.quantity,
    })
    .from(schema.cartItems)
    .where(
      and(
        eq(schema.cartItems.cartId, cartId),
        eq(schema.cartItems.productNumber, product.productNumber),
        eq(schema.cartItems.itemSignature, itemSignature),
      ),
    )
    .limit(1)

  const nextQty = clampQuantity((existing?.quantity ?? 0) + addQty)

  if (existing) {
    await db
      .update(schema.cartItems)
      .set({
        name: product.name,
        nameEn: product.nameEn,
        unitPrice,
        quantity: nextQty,
        selectedOptions: selected,
        note: cleanNote,
        itemSignature,
      })
      .where(eq(schema.cartItems.id, existing.id))
  } else {
    await db.insert(schema.cartItems).values({
      cartId,
      productNumber: product.productNumber,
      name: product.name,
      nameEn: product.nameEn,
      unitPrice,
      quantity: nextQty,
      selectedOptions: selected,
      note: cleanNote,
      itemSignature,
    })
  }

  await db
    .update(schema.carts)
    .set({ updatedAt: new Date() })
    .where(eq(schema.carts.id, cartId))

  return {
    ok: true,
    itemName: product.name,
    quantity: nextQty,
    unitPrice,
    selectedOptions: selected,
    note: cleanNote,
  }
}

export async function removeCartItem(
  db: Database,
  merchantId: string,
  customerPhone: string,
  productNumber: number,
): Promise<{ ok: boolean }> {
  const cartId = await getOrCreateCart(db, merchantId, customerPhone)

  const deleted = await db
    .delete(schema.cartItems)
    .where(
      and(
        eq(schema.cartItems.cartId, cartId),
        eq(schema.cartItems.productNumber, productNumber),
      ),
    )
    .returning({ id: schema.cartItems.id })

  return { ok: deleted.length > 0 }
}

export async function removeCartItemById(
  db: Database,
  merchantId: string,
  customerPhone: string,
  cartItemId: string,
): Promise<{ ok: boolean }> {
  const cartId = await getOrCreateCart(db, merchantId, customerPhone)

  const deleted = await db
    .delete(schema.cartItems)
    .where(and(eq(schema.cartItems.cartId, cartId), eq(schema.cartItems.id, cartItemId)))
    .returning({ id: schema.cartItems.id })

  if (deleted.length > 0) {
    await db.update(schema.carts).set({ updatedAt: new Date() }).where(eq(schema.carts.id, cartId))
  }

  return { ok: deleted.length > 0 }
}

export async function clearCart(
  db: Database,
  merchantId: string,
  customerPhone: string,
): Promise<void> {
  const [cart] = await db
    .select({ id: schema.carts.id })
    .from(schema.carts)
    .where(
      and(
        eq(schema.carts.merchantId, merchantId),
        eq(schema.carts.customerPhone, customerPhone),
      ),
    )
    .limit(1)

  if (!cart) return

  await db.delete(schema.cartItems).where(eq(schema.cartItems.cartId, cart.id))
}

function displayItemName(item: { name: string; nameEn: string | null }, lang: Lang): string {
  return lang === 'en' && item.nameEn?.trim() ? item.nameEn.trim() : item.name
}

export function formatCartText(
  items: CartItemRow[],
  subtotal: number,
  currency: string,
  lang: Lang,
): string {
  if (items.length === 0) {
    return lang === 'en' ? 'Your cart is empty.' : 'Votre panier est vide.'
  }

  const header = lang === 'en' ? '*Your cart:*' : '*Votre panier :*'
  const lines = items.map((item) => {
    const mods = formatItemModifiersText(item.selectedOptions, item.note, lang)
    const modSuffix = mods ? ` (${mods})` : ''
    return `• *#${item.productNumber}* ${displayItemName(item, lang)}${modSuffix} × ${item.quantity} = ${formatPrice(
      item.unitPrice * item.quantity,
      currency,
    )}`
  })
  const totalLine =
    lang === 'en'
      ? `*Subtotal: ${formatPrice(subtotal, currency)}*`
      : `*Sous-total : ${formatPrice(subtotal, currency)}*`

  return [header, ...lines, '', totalLine].join('\n')
}

export function formatInvoiceSummary(params: {
  items: CartItemRow[]
  subtotal: number
  deliveryFee: number
  collectionMode: 'delivery' | 'pickup'
  paymentMethod?: 'mtn' | 'orange' | 'cash'
  address?: string
  zoneName?: string
  scheduledFor?: string
  hasGps?: boolean
  currency: string
  lang: Lang
}): string {
  const {
    items,
    subtotal,
    deliveryFee,
    collectionMode,
    paymentMethod,
    address,
    zoneName,
    scheduledFor,
    hasGps,
    currency,
    lang,
  } = params

  const total = subtotal + (collectionMode === 'delivery' ? deliveryFee : 0)
  const lines: string[] = [
    lang === 'en' ? '*Order summary:*' : '*Récapitulatif de commande :*',
    ...items.map((i) => {
      const mods = formatItemModifiersText(i.selectedOptions, i.note, lang)
      const modSuffix = mods ? ` (${mods})` : ''
      return `• ${displayItemName(i, lang)}${modSuffix} × ${i.quantity} — ${formatPrice(
        i.unitPrice * i.quantity,
        currency,
      )}`
    }),
    '',
    `Mode : ${
      collectionMode === 'pickup'
        ? lang === 'en'
          ? 'Pickup'
          : 'À emporter'
        : lang === 'en'
          ? 'Delivery'
          : 'Livraison'
    }`,
  ]

  if (scheduledFor) {
    lines.push(
      `${lang === 'en' ? 'When' : 'Créneau'} : ${
        scheduledFor === 'ASAP'
          ? lang === 'en'
            ? 'Now (ASAP)'
            : 'Maintenant (ASAP)'
          : scheduledFor
      }`,
    )
  }

  if (collectionMode === 'delivery') {
    if (zoneName) {
      lines.push(`${lang === 'en' ? 'Zone' : 'Secteur'} : ${zoneName}`)
    }
    if (address) {
      lines.push(`${lang === 'en' ? 'Address' : 'Adresse'} : ${address}${hasGps ? ' (📍 GPS)' : ''}`)
    }
    lines.push(
      `${lang === 'en' ? 'Delivery fee' : 'Frais de livraison'} : ${formatPrice(
        deliveryFee,
        currency,
      )}`,
    )
  }

  if (paymentMethod) {
    const methodLabel =
      paymentMethod === 'mtn'
        ? 'MTN MoMo'
        : paymentMethod === 'orange'
          ? 'Orange Money'
          : lang === 'en'
            ? 'Cash'
            : 'Espèces'
    lines.push(`${lang === 'en' ? 'Payment' : 'Paiement'} : ${methodLabel}`)
  }

  lines.push(`*Total : ${formatPrice(total, currency)}*`)
  return lines.join('\n')
}

export async function reorderLastOrderToCart(
  db: Database,
  merchantId: string,
  customerPhone: string,
): Promise<
  | { ok: true; addedCount: number; orderNumber: string; subtotal: number }
  | { ok: false; reason: 'no_previous_order' | 'items_unavailable' }
> {
  const [lastOrder] = await db
    .select({ id: schema.orders.id, orderNumber: schema.orders.orderNumber })
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.merchantId, merchantId),
        eq(schema.orders.customerPhone, customerPhone),
        ne(schema.orders.status, 'cancelled'),
      ),
    )
    .orderBy(desc(schema.orders.createdAt))
    .limit(1)

  if (!lastOrder) {
    return { ok: false, reason: 'no_previous_order' }
  }

  const prevItems = await db
    .select({
      productNumber: schema.orderItems.productNumber,
      quantity: schema.orderItems.quantity,
      selectedOptions: schema.orderItems.selectedOptions,
      note: schema.orderItems.note,
    })
    .from(schema.orderItems)
    .where(eq(schema.orderItems.orderId, lastOrder.id))

  if (prevItems.length === 0) {
    return { ok: false, reason: 'items_unavailable' }
  }

  await clearCart(db, merchantId, customerPhone)
  let addedCount = 0
  for (const item of prevItems) {
    const res = await addCartItem(db, merchantId, customerPhone, item.productNumber, item.quantity, {
      selectedOptions: item.selectedOptions ?? [],
      note: item.note ?? null,
    })
    if (res.ok) addedCount++
  }

  if (addedCount === 0) {
    return { ok: false, reason: 'items_unavailable' }
  }

  const snapshot = await getCartWithItems(db, merchantId, customerPhone)
  return {
    ok: true,
    addedCount,
    orderNumber: lastOrder.orderNumber,
    subtotal: snapshot.subtotal,
  }
}

export async function createOrderFromCart(
  db: Database,
  params: {
    tenant: ResolvedWhatsAppTenant
    customerPhone: string
    customerName: string
    collectionMode: 'delivery' | 'pickup'
    paymentMethod: 'mtn' | 'orange' | 'cash'
    paymentPhone?: string
    address?: string
    deliveryLat?: string | null
    deliveryLng?: string | null
    scheduledFor?: string | null
    deliveryFee: number
  },
) {
  const {
    tenant,
    customerPhone,
    customerName,
    collectionMode,
    paymentMethod,
    paymentPhone,
    address,
    deliveryLat,
    deliveryLng,
    scheduledFor,
    deliveryFee,
  } = params

  const cart = await getCartWithItems(db, tenant.merchant.id, customerPhone)
  if (cart.items.length === 0) {
    throw new Error('Cannot create order from an empty cart')
  }

  const effectiveDeliveryFee = collectionMode === 'delivery' ? deliveryFee : 0
  const subtotal = cart.subtotal
  const total = subtotal + effectiveDeliveryFee

  // Atomic merchant order sequence increment
  const [seqRow] = await db
    .update(schema.merchants)
    .set({
      orderSeq: sql`${schema.merchants.orderSeq} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(schema.merchants.id, tenant.merchant.id))
    .returning({ orderSeq: schema.merchants.orderSeq })

  if (!seqRow) {
    throw new Error('Merchant not found during order sequence increment')
  }

  const orderNumber = `CMD-${seqRow.orderSeq}`
  const status = paymentMethod === 'cash' ? 'confirmed' : 'awaiting_payment'

  const [order] = await db
    .insert(schema.orders)
    .values({
      merchantId: tenant.merchant.id,
      orderNumber,
      customerPhone,
      customerName,
      customerPaymentPhone: paymentPhone ?? customerPhone,
      customerAddress: collectionMode === 'delivery' ? address ?? null : 'Retrait sur place',
      deliveryLat: collectionMode === 'delivery' ? deliveryLat ?? null : null,
      deliveryLng: collectionMode === 'delivery' ? deliveryLng ?? null : null,
      scheduledFor: scheduledFor ?? 'ASAP',
      collectionMode,
      status,
      paymentMethod,
      deliveryFee: effectiveDeliveryFee,
      subtotal,
      total,
      isTest: tenant.merchant.testMode,
    })
    .returning()

  if (!order) {
    throw new Error('Failed to insert order row')
  }

  await db.insert(schema.orderItems).values(
    cart.items.map((item) => ({
      orderId: order.id,
      productNumber: item.productNumber,
      name: item.name,
      nameEn: item.nameEn,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      subtotal: item.unitPrice * item.quantity,
      selectedOptions: item.selectedOptions ?? [],
      note: item.note ?? null,
    })),
  )

  let delivery: typeof schema.deliveries.$inferSelect | null = null
  if (paymentMethod === 'cash') {
    const [createdDelivery] = await db
      .insert(schema.deliveries)
      .values({
        merchantId: tenant.merchant.id,
        orderId: order.id,
        orderNumber,
        clientPhone: customerPhone,
        clientName: customerName,
        address: collectionMode === 'delivery' ? address ?? null : 'Retrait sur place',
        deliveryLat: collectionMode === 'delivery' ? deliveryLat ?? null : null,
        deliveryLng: collectionMode === 'delivery' ? deliveryLng ?? null : null,
        scheduledFor: scheduledFor ?? 'ASAP',
        items: cart.items.map((item) => ({
          productNumber: item.productNumber,
          name: item.name,
          unitPrice: item.unitPrice,
          quantity: item.quantity,
          selectedOptions: item.selectedOptions ?? [],
          note: item.note ?? null,
        })),
        deliveryFee: effectiveDeliveryFee,
        total,
        paymentMethod,
        status: 'preparing',
      })
      .returning()
    delivery = createdDelivery ?? null
  }

  await clearCart(db, tenant.merchant.id, customerPhone)

  return {
    order,
    items: cart.items,
    delivery,
  }
}
