import { logger } from '@/lib/logger'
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
    collectionMode: string
    paymentMethod: string | null
    total: number
  },
  items: CartItemRow[],
): Promise<void> {
  if (!tenant.merchant.ownerPhone) return

  const currency = tenant.merchant.currency
  const itemLines = items.map(
    (i) => `• ${i.name} × ${i.quantity} (${formatPrice(i.unitPrice * i.quantity, currency)})`,
  )

  const lines = [
    `🔔 *Nouvelle commande ${order.orderNumber}*`,
    `Client : ${order.customerName || 'Client'} (+${order.customerPhone})`,
    `Mode : ${order.collectionMode === 'pickup' ? 'À emporter' : 'Livraison'}`,
    order.customerAddress ? `Adresse : ${order.customerAddress}` : null,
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
    items: Array<{ productNumber: number; name: string; unitPrice: number; quantity: number }>
    total: number
    paymentMethod: string | null
  },
): Promise<void> {
  const currency = tenant.merchant.currency
  const itemLines = delivery.items.map((i) => `• ${i.name} × ${i.quantity}`)

  const lines = [
    `🛵 *Nouvelle course ${delivery.orderNumber}* — ${tenant.merchant.name}`,
    `Client : ${delivery.clientName || 'Client'} (+${delivery.clientPhone})`,
    `Adresse : ${delivery.address || 'À préciser'}`,
    `Paiement : ${delivery.paymentMethod === 'cash' ? `Espèces à encaisser (${formatPrice(delivery.total, currency)})` : `Déjà réglé (${formatPrice(delivery.total, currency)})`}`,
    '',
    ...itemLines,
    '',
    'Commandes : *pris*, *arrivé*, *livré*, ou *problème <raison>*',
  ]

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
