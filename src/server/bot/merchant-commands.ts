import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import { schema, type Database } from '@/db'
import { phonesEqual } from '@/lib/phone'
import type { WhatsAppCredentials } from '../providers/whatsapp'
import type { ResolvedWhatsAppTenant } from '../whatsapp-tenant'
import { formatPrice, t, type Lang } from './i18n'
import { notifyClientText, notifyDriverAssigned } from './notifications'

export type MerchantCommand =
  | { type: 'list' }
  | { type: 'ready'; orderRef: string }
  | { type: 'assign'; orderRef: string; driverQuery?: string }
  | { type: 'stock_out'; productNumber: number }
  | { type: 'stock_in'; productNumber: number }
  | { type: 'store_close' }
  | { type: 'store_open' }
  | { type: 'client_mode' }
  | { type: 'help' }
  | { type: 'unknown' }

/**
 * Checks strict E.164 equality between sender phone and merchant owner phone.
 */
export function isMerchantOwner(from: string, ownerPhone: string | null): boolean {
  if (!ownerPhone) return false
  return phonesEqual(from, ownerPhone)
}

/**
 * Normalizes order references like `CMD-12`, `cmd 12`, `#12`, or `12` into `CMD-12`.
 */
export function extractOrderRef(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const match = trimmed.match(/^(?:cmd[-\s]?|#)?(\d{1,8})$/i)
  if (!match || !match[1]) return null
  return `CMD-${Number.parseInt(match[1], 10)}`
}

/**
 * Parses merchant WhatsApp commands safely using anchored command tokens
 * (avoids substring bugs and preserves numeric driver indices).
 */
export function parseMerchantCommand(text: string): MerchantCommand {
  const trimmed = text.trim()
  if (!trimmed) return { type: 'unknown' }

  const lower = trimmed.toLowerCase()
  if (lower === '#client') {
    return { type: 'client_mode' }
  }

  if (/^(?:liste|commandes|actives|orders|list)\b/i.test(trimmed)) {
    return { type: 'list' }
  }

  if (/^(?:aide|help|menu)\b/i.test(trimmed)) {
    return { type: 'help' }
  }

  const readyMatch = trimmed.match(
    /^(?:pr[eê]t|ready)\s+((?:cmd[-\s]?|#)?\d+)\b/i,
  )
  if (readyMatch?.[1]) {
    const orderRef = extractOrderRef(readyMatch[1])
    if (orderRef) return { type: 'ready', orderRef }
  }

  const assignMatch = trimmed.match(
    /^(?:livreur|driver|assign)\s+((?:cmd[-\s]?|#)?\d+)(?:\s+(.+))?$/i,
  )
  if (assignMatch?.[1]) {
    const orderRef = extractOrderRef(assignMatch[1])
    if (orderRef) {
      const driverQuery = assignMatch[2]?.trim()
      return driverQuery
        ? { type: 'assign', orderRef, driverQuery }
        : { type: 'assign', orderRef }
    }
  }

  const stockOutMatch = trimmed.match(
    /^(?:rupture|[eé]puis[eé]|out|soldout)\s+#?(\d{1,6})\b/i,
  )
  if (stockOutMatch?.[1]) {
    return { type: 'stock_out', productNumber: Number.parseInt(stockOutMatch[1], 10) }
  }

  const stockInMatch = trimmed.match(
    /^(?:dispo|disponible|retour|restock|available)\s+#?(\d{1,6})\b/i,
  )
  if (stockInMatch?.[1]) {
    return { type: 'stock_in', productNumber: Number.parseInt(stockInMatch[1], 10) }
  }

  if (/^(?:ferm[eé]|fermer|close|closed)(?:\s|$)/i.test(trimmed)) {
    return { type: 'store_close' }
  }

  if (/^(?:ouvert|ouvrir|open)(?:\s|$)/i.test(trimmed)) {
    return { type: 'store_open' }
  }

  return { type: 'unknown' }
}

function resolveDriver(
  drivers: ResolvedWhatsAppTenant['drivers'],
  driverQuery?: string,
) {
  if (drivers.length === 0) return null
  if (!driverQuery) {
    return drivers.length === 1 ? drivers[0] : null
  }

  if (/^\d+$/.test(driverQuery)) {
    const idx = Number.parseInt(driverQuery, 10) - 1
    if (idx >= 0 && idx < drivers.length) {
      return drivers[idx] ?? null
    }
    return null
  }

  const q = driverQuery.toLowerCase()
  return drivers.find((d) => d.name.toLowerCase().includes(q)) ?? null
}

function merchantHelpText(lang: Lang): string {
  if (lang === 'en') {
    return [
      '*Owner commands:*',
      '• *list* — Active orders & drivers',
      '• *ready CMD-12* (or *ready 12*) — Mark order ready',
      '• *driver CMD-12 [name|number]* — Assign driver',
      '• *out #3* / *available #3* — Mark product out/in stock',
      '• *closed* / *open* — Close or reopen store immediately',
      '• *#client* — Switch to client test mode',
    ].join('\n')
  }
  return [
    '*Commandes gérant :*',
    '• *liste* — Commandes actives & livreurs',
    '• *prêt CMD-12* (ou *prêt 12*) — Marquer commande prête',
    '• *livreur CMD-12 [nom|numéro]* — Assigner un livreur',
    '• *rupture #3* / *dispo #3* — Mettre un plat en rupture ou dispo',
    '• *fermé* / *ouvert* — Fermer ou rouvrir la boutique',
    '• *#client* — Tester le bot en tant que client',
  ].join('\n')
}

export async function handleMerchantMessage(params: {
  db: Database
  tenant: ResolvedWhatsAppTenant
  creds: WhatsAppCredentials
  text: string
  lang: Lang
}): Promise<{ replies: string[]; enterClientMode?: boolean }> {
  const { db, tenant, creds, text, lang } = params
  const cmd = parseMerchantCommand(text)

  if (cmd.type === 'client_mode') {
    return {
      replies: [t(lang, 'clientModeEntered', { merchant: tenant.merchant.name })],
      enterClientMode: true,
    }
  }

  if (cmd.type === 'help' || cmd.type === 'unknown') {
    return { replies: [merchantHelpText(lang)] }
  }

  if (cmd.type === 'stock_out' || cmd.type === 'stock_in') {
    const nextActive = cmd.type === 'stock_in'
    const [updatedProd] = await db
      .update(schema.products)
      .set({ isActive: nextActive, updatedAt: new Date() })
      .where(
        and(
          eq(schema.products.merchantId, tenant.merchant.id),
          eq(schema.products.productNumber, cmd.productNumber),
        ),
      )
      .returning({
        productNumber: schema.products.productNumber,
        name: schema.products.name,
      })

    if (!updatedProd) {
      return {
        replies: [
          lang === 'en'
            ? `Product *#${cmd.productNumber}* not found in your catalog.`
            : `Produit *#${cmd.productNumber}* introuvable dans votre catalogue.`,
        ],
      }
    }

    return {
      replies: [
        nextActive
          ? lang === 'en'
            ? `✅ *#${updatedProd.productNumber} ${updatedProd.name}* is back in stock and visible on the menu.`
            : `✅ *#${updatedProd.productNumber} ${updatedProd.name}* remis disponible au menu.`
          : lang === 'en'
            ? `🚫 *#${updatedProd.productNumber} ${updatedProd.name}* marked out of stock (hidden from menu).`
            : `🚫 *#${updatedProd.productNumber} ${updatedProd.name}* marqué en rupture (masqué du menu).`,
      ],
    }
  }

  if (cmd.type === 'store_close' || cmd.type === 'store_open') {
    const nextOpen = cmd.type === 'store_open'
    await db
      .update(schema.merchants)
      .set({ isOpen: nextOpen, updatedAt: new Date() })
      .where(eq(schema.merchants.id, tenant.merchant.id))

    return {
      replies: [
        nextOpen
          ? lang === 'en'
            ? `🟢 Store *${tenant.merchant.name}* is now OPEN for WhatsApp orders.`
            : `🟢 Boutique *${tenant.merchant.name}* ouverte ! Les clients peuvent commander.`
          : lang === 'en'
            ? `🔒 Store *${tenant.merchant.name}* is temporarily CLOSED. Customers will be notified.`
            : `🔒 Boutique *${tenant.merchant.name}* fermée temporairement. Les clients en seront informés.`,
      ],
    }
  }

  if (cmd.type === 'list') {
    const activeDeliveries = await db
      .select()
      .from(schema.deliveries)
      .where(
        and(
          eq(schema.deliveries.merchantId, tenant.merchant.id),
          inArray(schema.deliveries.status, ['preparing', 'ready', 'en_route', 'arrived']),
        ),
      )
      .orderBy(desc(schema.deliveries.createdAt))
      .limit(20)

    const orderLines =
      activeDeliveries.length === 0
        ? [lang === 'en' ? 'No active orders right now.' : 'Aucune commande active pour le moment.']
        : activeDeliveries.map(
            (d) =>
              `• *${d.orderNumber}* — ${d.clientName || d.clientPhone} (${formatPrice(
                d.total,
                tenant.merchant.currency,
              )}) [${d.status}]${d.driverName ? ` → ${d.driverName}` : ''}`,
          )

    const driverLines =
      tenant.drivers.length === 0
        ? [lang === 'en' ? 'No active drivers configured.' : 'Aucun livreur actif configuré.']
        : tenant.drivers.map((drv, idx) => `${idx + 1}. ${drv.name} (+${drv.phone})`)

    return {
      replies: [
        [
          lang === 'en' ? '*Active orders:*' : '*Commandes actives :*',
          ...orderLines,
          '',
          lang === 'en' ? '*Drivers:*' : '*Livreurs :*',
          ...driverLines,
        ].join('\n'),
      ],
    }
  }

  if (cmd.type === 'ready') {
    const [order] = await db
      .select()
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.merchantId, tenant.merchant.id),
          eq(schema.orders.orderNumber, cmd.orderRef),
        ),
      )
      .orderBy(asc(schema.orders.createdAt))
      .limit(1)

    if (!order) {
      return {
        replies: [
          lang === 'en'
            ? `Order *${cmd.orderRef}* not found.`
            : `Commande *${cmd.orderRef}* introuvable.`,
        ],
      }
    }

    await db
      .update(schema.orders)
      .set({ status: 'ready', updatedAt: new Date() })
      .where(eq(schema.orders.id, order.id))

    const [delivery] = await db
      .select()
      .from(schema.deliveries)
      .where(
        and(
          eq(schema.deliveries.merchantId, tenant.merchant.id),
          eq(schema.deliveries.orderNumber, cmd.orderRef),
        ),
      )
      .limit(1)

    let assignedDriver: ResolvedWhatsAppTenant['drivers'][number] | null = null

    if (delivery) {
      const shouldAutoAssign =
        order.collectionMode === 'delivery' && !delivery.driverPhone && tenant.drivers.length > 0
      assignedDriver = shouldAutoAssign ? tenant.drivers[0] ?? null : null

      const [updatedDelivery] = await db
        .update(schema.deliveries)
        .set({
          status: 'ready',
          ...(assignedDriver
            ? { driverName: assignedDriver.name, driverPhone: assignedDriver.phone }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(schema.deliveries.id, delivery.id))
        .returning()

      if (assignedDriver && updatedDelivery) {
        await notifyDriverAssigned(creds, assignedDriver.phone, tenant, updatedDelivery)
      }
    }

    await notifyClientText(
      creds,
      order.customerPhone,
      order.collectionMode === 'pickup'
        ? `✅ Votre commande *${order.orderNumber}* chez *${tenant.merchant.name}* est prête pour le retrait !`
        : `✅ Votre commande *${order.orderNumber}* chez *${tenant.merchant.name}* est prête et va être remise au livreur !`,
    )

    return {
      replies: [
        assignedDriver
          ? `✅ *${cmd.orderRef}* marquée prête et assignée automatiquement à *${assignedDriver.name}*. Client notifié.`
          : `✅ *${cmd.orderRef}* marquée prête. Client notifié.`,
      ],
    }
  }

  // cmd.type === 'assign'
  const [delivery] = await db
    .select()
    .from(schema.deliveries)
    .where(
      and(
        eq(schema.deliveries.merchantId, tenant.merchant.id),
        eq(schema.deliveries.orderNumber, cmd.orderRef),
      ),
    )
    .limit(1)

  if (!delivery) {
    return {
      replies: [
        lang === 'en'
          ? `Delivery for *${cmd.orderRef}* not found (make sure the order is confirmed).`
          : `Livraison introuvable pour *${cmd.orderRef}* (la commande doit être confirmée).`,
      ],
    }
  }

  if (tenant.drivers.length === 0) {
    return {
      replies: [
        lang === 'en'
          ? 'No active drivers configured in your store settings.'
          : 'Aucun livreur actif configuré dans les paramètres de votre boutique.',
      ],
    }
  }

  const chosenDriver = resolveDriver(tenant.drivers, cmd.driverQuery)
  if (!chosenDriver) {
    const listText = tenant.drivers.map((d, idx) => `${idx + 1}. ${d.name}`).join('\n')
    return {
      replies: [
        lang === 'en'
          ? `Please specify a valid driver name or number:\n${listText}\nExample: *driver ${cmd.orderRef} 1*`
          : `Précisez le numéro ou le nom du livreur :\n${listText}\nExemple : *livreur ${cmd.orderRef} 1*`,
      ],
    }
  }

  const [updatedDelivery] = await db
    .update(schema.deliveries)
    .set({
      driverName: chosenDriver.name,
      driverPhone: chosenDriver.phone,
      updatedAt: new Date(),
    })
    .where(eq(schema.deliveries.id, delivery.id))
    .returning()

  if (updatedDelivery) {
    await notifyDriverAssigned(creds, chosenDriver.phone, tenant, updatedDelivery)
  }

  await notifyClientText(
    creds,
    delivery.clientPhone,
    `🛵 Le livreur *${chosenDriver.name}* a été assigné à votre commande *${delivery.orderNumber}*.`,
  )

  return {
    replies: [
      `✅ Livreur *${chosenDriver.name}* assigné à *${cmd.orderRef}*. Livreur et client notifiés.`,
    ],
  }
}
