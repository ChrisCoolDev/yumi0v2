import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { schema, type Database } from '@/db'
import { phonesEqual } from '@/lib/phone'
import type { WhatsAppCredentials } from '../providers/whatsapp'
import type { ResolvedWhatsAppTenant } from '../whatsapp-tenant'
import { formatPrice, type Lang } from './i18n'
import { extractOrderRef } from './merchant-commands'
import { notifyClientText, notifyMerchantText } from './notifications'

export type DriverCommand =
  | { type: 'list' }
  | { type: 'en_route'; orderRef?: string }
  | { type: 'arrived'; orderRef?: string }
  | { type: 'delivered'; orderRef?: string }
  | { type: 'problem'; orderRef?: string; note?: string }
  | { type: 'help' }
  | { type: 'unknown' }

export function findDriverByPhone(
  from: string,
  drivers: ResolvedWhatsAppTenant['drivers'],
) {
  return drivers.find((d) => phonesEqual(from, d.phone)) ?? null
}

function parseOptionalRefAndRest(rest: string): { orderRef?: string; note?: string } {
  const trimmed = rest.trim()
  if (!trimmed) return {}
  const parts = trimmed.split(/\s+/)
  const firstRef = extractOrderRef(parts[0] ?? '')
  if (firstRef) {
    const note = parts.slice(1).join(' ').trim()
    return note ? { orderRef: firstRef, note } : { orderRef: firstRef }
  }
  return { note: trimmed }
}

export function parseDriverCommand(text: string): DriverCommand {
  const trimmed = text.trim()
  if (!trimmed) return { type: 'unknown' }

  if (/^(?:liste|list|courses)(?:\s|$)/i.test(trimmed)) {
    return { type: 'list' }
  }

  if (/^(?:aide|help)(?:\s|$)/i.test(trimmed)) {
    return { type: 'help' }
  }

  const enRouteMatch = trimmed.match(/^(?:pris|go|parti|picked)(?:\s+(.*))?$/i)
  if (enRouteMatch) {
    const { orderRef } = parseOptionalRefAndRest(enRouteMatch[1] ?? '')
    return orderRef ? { type: 'en_route', orderRef } : { type: 'en_route' }
  }

  const arrivedMatch = trimmed.match(/^(?:arriv[ée]|ici|l[àa]|arrived)(?:\s+(.*))?$/i)
  if (arrivedMatch) {
    const { orderRef } = parseOptionalRefAndRest(arrivedMatch[1] ?? '')
    return orderRef ? { type: 'arrived', orderRef } : { type: 'arrived' }
  }

  const deliveredMatch = trimmed.match(/^(?:livr[ée]|done|fait|delivered)(?:\s+(.*))?$/i)
  if (deliveredMatch) {
    const { orderRef } = parseOptionalRefAndRest(deliveredMatch[1] ?? '')
    return orderRef ? { type: 'delivered', orderRef } : { type: 'delivered' }
  }

  const problemMatch = trimmed.match(/^(?:probl[èe]me|souci|pb|problem)(?:\s+(.*))?$/i)
  if (problemMatch) {
    const parsed = parseOptionalRefAndRest(problemMatch[1] ?? '')
    return { type: 'problem', ...parsed }
  }

  return { type: 'unknown' }
}

function driverHelpText(lang: Lang): string {
  if (lang === 'en') {
    return [
      '*Driver commands:*',
      '• *list* — Active assigned deliveries',
      '• *go [CMD-X]* — Picked up & on the way',
      '• *arrived [CMD-X]* — Arrived at customer location',
      '• *done [CMD-X]* — Marked delivered',
      '• *problem [CMD-X] [note]* — Report an issue',
    ].join('\n')
  }
  return [
    '*Commandes livreur :*',
    '• *liste* — Vos courses assignées',
    '• *pris [CMD-X]* — Commande récupérée, en route',
    '• *arrivé [CMD-X]* — Arrivé chez le client',
    '• *livré [CMD-X]* — Livraison terminée',
    '• *problème [CMD-X] [raison]* — Signaler un incident',
  ].join('\n')
}

export async function handleDriverMessage(params: {
  db: Database
  tenant: ResolvedWhatsAppTenant
  creds: WhatsAppCredentials
  driver: ResolvedWhatsAppTenant['drivers'][number]
  text: string
  lang: Lang
}): Promise<string[]> {
  const { db, tenant, creds, driver, text, lang } = params
  const cmd = parseDriverCommand(text)

  if (cmd.type === 'help' || cmd.type === 'unknown') {
    return [driverHelpText(lang)]
  }

  const openDeliveries = await db
    .select()
    .from(schema.deliveries)
    .where(
      and(
        eq(schema.deliveries.merchantId, tenant.merchant.id),
        inArray(schema.deliveries.status, ['preparing', 'ready', 'en_route', 'arrived']),
      ),
    )
    .orderBy(desc(schema.deliveries.createdAt))

  const myDeliveries = openDeliveries.filter(
    (d) => d.driverPhone && phonesEqual(d.driverPhone, driver.phone),
  )

  if (cmd.type === 'list') {
    if (myDeliveries.length === 0) {
      return [
        lang === 'en'
          ? 'You have no active deliveries assigned right now.'
          : 'Vous n’avez aucune course active assignée pour le moment.',
      ]
    }

    const lines = myDeliveries.map(
      (d) =>
        `• *${d.orderNumber}* — ${d.clientName || d.clientPhone} | ${d.address || '-'} | ${formatPrice(
          d.total,
          tenant.merchant.currency,
        )} [${d.status}]`,
    )
    return [[lang === 'en' ? '*Your deliveries:*' : '*Vos courses :*', ...lines].join('\n')]
  }

  if (myDeliveries.length === 0) {
    return [
      lang === 'en'
        ? 'No active delivery assigned to you.'
        : 'Aucune livraison active ne vous est assignée.',
    ]
  }

  let target = cmd.orderRef
    ? myDeliveries.find((d) => d.orderNumber === cmd.orderRef)
    : myDeliveries.length === 1
      ? myDeliveries[0]
      : undefined

  if (!target) {
    if (cmd.orderRef) {
      return [`Commande *${cmd.orderRef}* introuvable dans vos courses actives.`]
    }
    const choices = myDeliveries.map((d) => `• *${d.orderNumber}* (${d.address || '-'})`).join('\n')
    return [
      `Vous avez plusieurs courses actives. Précisez la référence (ex: *pris ${myDeliveries[0]?.orderNumber}*) :\n${choices}`,
    ]
  }

  if (cmd.type === 'en_route') {
    await db
      .update(schema.deliveries)
      .set({ status: 'en_route', updatedAt: new Date() })
      .where(eq(schema.deliveries.id, target.id))
    if (target.orderId) {
      await db
        .update(schema.orders)
        .set({ status: 'delivering', updatedAt: new Date() })
        .where(eq(schema.orders.id, target.orderId))
    }

    await notifyClientText(
      creds,
      target.clientPhone,
      `🛵 Votre livreur *${driver.name}* est en route avec votre commande *${target.orderNumber}* !`,
    )
    return [`✅ Course *${target.orderNumber}* passée à *en route*. Client notifié.`]
  }

  if (cmd.type === 'arrived') {
    await db
      .update(schema.deliveries)
      .set({ status: 'arrived', updatedAt: new Date() })
      .where(eq(schema.deliveries.id, target.id))
    if (target.orderId) {
      await db
        .update(schema.orders)
        .set({ status: 'delivering', updatedAt: new Date() })
        .where(eq(schema.orders.id, target.orderId))
    }

    await notifyClientText(
      creds,
      target.clientPhone,
      `📍 Votre livreur *${driver.name}* est arrivé avec votre commande *${target.orderNumber}* !`,
    )
    return [`✅ Client notifié de votre arrivée pour *${target.orderNumber}*.`]
  }

  if (cmd.type === 'delivered') {
    await db
      .update(schema.deliveries)
      .set({ status: 'delivered', updatedAt: new Date() })
      .where(eq(schema.deliveries.id, target.id))
    if (target.orderId) {
      await db
        .update(schema.orders)
        .set({ status: 'delivered', updatedAt: new Date() })
        .where(eq(schema.orders.id, target.orderId))
    }

    await db
      .update(schema.customers)
      .set({
        completedOrdersCount: sql`${schema.customers.completedOrdersCount} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.customers.merchantId, tenant.merchant.id),
          eq(schema.customers.phone, target.clientPhone),
        ),
      )

    await Promise.all([
      notifyClientText(
        creds,
        target.clientPhone,
        `🎉 Merci ! Votre commande *${target.orderNumber}* a été livrée. Bon appétit / bonne utilisation !`,
      ),
      notifyMerchantText(
        creds,
        tenant,
        `✅ Commande *${target.orderNumber}* livrée par *${driver.name}*.`,
      ),
    ])

    return [`✅ Livraison *${target.orderNumber}* clôturée. Client et gérant notifiés.`]
  }

  // cmd.type === 'problem'
  await db
    .update(schema.deliveries)
    .set({ status: 'problem', updatedAt: new Date() })
    .where(eq(schema.deliveries.id, target.id))

  const reason = cmd.note ? ` : ${cmd.note}` : ''
  await notifyMerchantText(
    creds,
    tenant,
    `⚠️ Incident signalé par le livreur *${driver.name}* sur *${target.orderNumber}*${reason}`,
  )

  return [`⚠️ Incident signalé au gérant pour *${target.orderNumber}*.`]
}
