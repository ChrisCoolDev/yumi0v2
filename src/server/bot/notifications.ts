import { logger } from '@/lib/logger'
import { formatItemModifiersText, type SelectedOption } from '@/lib/product-options'
import { sendTextMessage, type WhatsAppCredentials } from '../providers/whatsapp'
import type { ResolvedWhatsAppTenant } from '../whatsapp-tenant'
import type { CartItemRow } from './cart'
import { formatPrice } from './i18n'

export async function notifyMerchantText(
  creds: WhatsAppCredentials,
  tenant: ResolvedWhatsAppTenant,
  text: string,
): Promise<void> {
  if (!tenant.merchant.ownerPhone) return
  try {
    await sendTextMessage(creds, tenant.merchant.ownerPhone, text)
  } catch (error) {
    logger.warn('Failed to send WhatsApp notification to merchant', {
      merchantId: tenant.merchant.id,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

export async function notifyClientText(
  creds: WhatsAppCredentials,
  clientPhone: string,
  text: string,
): Promise<void> {
  try {
    await sendTextMessage(creds, clientPhone, text)
  } catch (error) {
    logger.warn('Failed to send WhatsApp notification to client', {
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

export async function notifyMerchantNewOrder(
  creds: WhatsAppCredentials,
  tenant: ResolvedWhatsAppTenant,
  order: {
    orderNumber: string
    customerPhone: string
    customerName: string | null
    customerAddress: string | null
    deliveryLat?: string | null
    deliveryLng?: string | null
    scheduledFor?: string | null
    collectionMode: string
    paymentMethod: string | null
    total: number
  },
  items: CartItemRow[],
): Promise<void> {
  if (!tenant.merchant.ownerPhone) return

  const currency = tenant.merchant.currency
  const itemLines = items.map((i) => {
    const mods = formatItemModifiersText(i.selectedOptions, i.note)
    const modSuffix = mods ? ` (${mods})` : ''
    return `• ${i.name}${modSuffix} × ${i.quantity} (${formatPrice(i.unitPrice * i.quantity, currency)})`
  })

  const gpsLine =
    order.deliveryLat && order.deliveryLng
      ? `📍 GPS : https://maps.google.com/?q=${order.deliveryLat},${order.deliveryLng}`
      : null

  const lines = [
    `🔔 *Nouvelle commande ${order.orderNumber}*`,
    `Client : ${order.customerName || 'Client'} (+${order.customerPhone})`,
    `Mode : ${order.collectionMode === 'pickup' ? 'À emporter' : 'Livraison'}`,
    order.scheduledFor ? `🕒 Créneau : ${order.scheduledFor}` : null,
    order.customerAddress ? `Adresse : ${order.customerAddress}` : null,
    gpsLine,
    `Paiement : ${order.paymentMethod ?? '-'}`,
    '',
    ...itemLines,
    '',
    `*Total : ${formatPrice(order.total, currency)}*`,
    '',
    `Actions rapides : *prêt ${order.orderNumber}* ou *livreur ${order.orderNumber}*`,
  ].filter((l): l is string => l !== null)

  await notifyMerchantText(creds, tenant, lines.join('\n'))
}

export async function notifyDriverAssigned(
  creds: WhatsAppCredentials,
  driverPhone: string,
  tenant: ResolvedWhatsAppTenant,
  delivery: {
    orderNumber: string
    clientName: string | null
    clientPhone: string
    address: string | null
    deliveryLat?: string | null
    deliveryLng?: string | null
    scheduledFor?: string | null
    items: Array<{
      productNumber: number
      name: string
      unitPrice: number
      quantity: number
      selectedOptions?: SelectedOption[]
      note?: string | null
    }>
    total: number
    paymentMethod: string | null
  },
): Promise<void> {
  const currency = tenant.merchant.currency
  const itemLines = delivery.items.map((i) => {
    const mods = formatItemModifiersText(i.selectedOptions, i.note)
    const modSuffix = mods ? ` (${mods})` : ''
    return `• ${i.name}${modSuffix} × ${i.quantity}`
  })
  const gpsLine =
    delivery.deliveryLat && delivery.deliveryLng
      ? `📍 Google Maps : https://maps.google.com/?q=${delivery.deliveryLat},${delivery.deliveryLng}`
      : null

  const lines = [
    `🛵 *Nouvelle course ${delivery.orderNumber}* — ${tenant.merchant.name}`,
    `Client : ${delivery.clientName || 'Client'} (+${delivery.clientPhone})`,
    delivery.scheduledFor ? `🕒 Créneau : ${delivery.scheduledFor}` : null,
    `Adresse : ${delivery.address || 'À préciser'}`,
    gpsLine,
    `Paiement : ${delivery.paymentMethod === 'cash' ? `Espèces à encaisser (${formatPrice(delivery.total, currency)})` : `Déjà réglé (${formatPrice(delivery.total, currency)})`}`,
    '',
    ...itemLines,
    '',
    'Commandes : *pris*, *arrivé*, *livré*, ou *problème <raison>*',
  ].filter((l): l is string => l !== null)

  try {
    await sendTextMessage(creds, driverPhone, lines.join('\n'))
  } catch (error) {
    logger.warn('Failed to send WhatsApp notification to driver', {
      merchantId: tenant.merchant.id,
      orderNumber: delivery.orderNumber,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}
