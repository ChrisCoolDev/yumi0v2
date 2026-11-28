import { and, eq, ne } from 'drizzle-orm'
import { schema, type Database } from '@/db'
import { decryptSecret } from '@/lib/crypto'
import type { AppEnv } from '@/lib/env'
import { formatPrice } from '../bot/i18n'
import { notifyClientText, notifyMerchantNewOrder } from '../bot/notifications'
import type { NotchPayCredentials } from '../providers/notchpay'
import type { WhatsAppCredentials } from '../providers/whatsapp'
import type { ResolvedWhatsAppTenant } from '../whatsapp-tenant'

export async function loadMerchantNotchPayCredentials(
  db: Database,
  merchantId: string,
  encryptionKey: string,
): Promise<NotchPayCredentials | null> {
  if (!encryptionKey) return null

  const [pay] = await db
    .select()
    .from(schema.paymentAccounts)
    .where(
      and(
        eq(schema.paymentAccounts.merchantId, merchantId),
        eq(schema.paymentAccounts.provider, 'notchpay'),
        eq(schema.paymentAccounts.status, 'active'),
      ),
    )
    .limit(1)

  if (!pay || !pay.publicKey) return null

  const [secretKey, webhookHash] = await Promise.all([
    pay.secretKeyEnc ? decryptSecret(pay.secretKeyEnc, encryptionKey) : Promise.resolve(''),
    pay.webhookHashEnc ? decryptSecret(pay.webhookHashEnc, encryptionKey) : Promise.resolve(''),
  ])

  return {
    publicKey: pay.publicKey,
    secretKey,
    webhookHash,
    sandbox: pay.sandbox,
  }
}

export async function resolveTenantByMerchantId(
  db: Database,
  merchantId: string,
  encryptionKey: string,
): Promise<ResolvedWhatsAppTenant | null> {
  if (!merchantId || !encryptionKey) return null

  const [row] = await db
    .select({
      merchant: schema.merchants,
      wa: schema.whatsappAccounts,
    })
    .from(schema.merchants)
    .innerJoin(
      schema.whatsappAccounts,
      and(
        eq(schema.whatsappAccounts.merchantId, schema.merchants.id),
        eq(schema.whatsappAccounts.status, 'active'),
      ),
    )
    .where(and(eq(schema.merchants.id, merchantId), ne(schema.merchants.status, 'suspended')))
    .limit(1)

  if (!row) return null

  const accessToken = await decryptSecret(row.wa.accessTokenEnc, encryptionKey)

  const [drivers, [pay]] = await Promise.all([
    db
      .select({
        id: schema.merchantDrivers.id,
        name: schema.merchantDrivers.name,
        phone: schema.merchantDrivers.phone,
      })
      .from(schema.merchantDrivers)
      .where(
        and(
          eq(schema.merchantDrivers.merchantId, row.merchant.id),
          eq(schema.merchantDrivers.status, 'active'),
        ),
      ),
    db
      .select({
        publicKey: schema.paymentAccounts.publicKey,
        sandbox: schema.paymentAccounts.sandbox,
        enabledMethods: schema.paymentAccounts.enabledMethods,
        allowPickup: schema.paymentAccounts.allowPickup,
        allowDelivery: schema.paymentAccounts.allowDelivery,
      })
      .from(schema.paymentAccounts)
      .where(
        and(
          eq(schema.paymentAccounts.merchantId, row.merchant.id),
          eq(schema.paymentAccounts.provider, 'notchpay'),
        ),
      )
      .limit(1),
  ])

  return {
    merchant: {
      id: row.merchant.id,
      slug: row.merchant.slug,
      name: row.merchant.name,
      description: row.merchant.description,
      currency: row.merchant.currency,
      language: row.merchant.language === 'en' ? 'en' : 'fr',
      ownerPhone: row.merchant.ownerPhone,
      status: row.merchant.status,
      testMode: row.merchant.testMode,
      isOpen: row.merchant.isOpen,
      openingHoursText: row.merchant.openingHoursText,
      maxCashOrderAmount: row.merchant.maxCashOrderAmount,
      requireMomoFirstOrder: row.merchant.requireMomoFirstOrder,
    },
    whatsapp: {
      phoneNumberId: row.wa.phoneNumberId,
      accessToken,
      wabaId: row.wa.wabaId,
      flowId: row.wa.flowId,
    },
    drivers,
    paymentConfig: pay
      ? {
          configured: Boolean(pay.publicKey),
          sandbox: pay.sandbox,
          enabledMethods: pay.enabledMethods,
          allowPickup: pay.allowPickup,
          allowDelivery: pay.allowDelivery,
        }
      : {
          configured: false,
          sandbox: true,
          enabledMethods: { mtn: true, orange: true, cash: true },
          allowPickup: true,
          allowDelivery: true,
        },
  }
}

async function resetCustomerSessionIdle(
  db: Database,
  merchantId: string,
  customerPhone: string,
): Promise<void> {
  const [existing] = await db
    .select({ data: schema.conversationSessions.data })
    .from(schema.conversationSessions)
    .where(
      and(
        eq(schema.conversationSessions.merchantId, merchantId),
        eq(schema.conversationSessions.customerPhone, customerPhone),
      ),
    )
    .limit(1)

  if (!existing) return

  const preserveClientMode = Boolean(
    (existing.data as Record<string, unknown> | null)?.merchantClientMode,
  )

  await db
    .update(schema.conversationSessions)
    .set({
      step: 'idle',
      greeted: false,
      data: preserveClientMode ? { merchantClientMode: true } : {},
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.conversationSessions.merchantId, merchantId),
        eq(schema.conversationSessions.customerPhone, customerPhone),
      ),
    )
}

/**
 * Atomically transitions an `awaiting_payment` order to `paid`, inserts the delivery row,
 * resets the customer session, and notifies client & merchant over WhatsApp once.
 */
export async function settleOrderPaymentSuccess(params: {
  db: Database
  appEnv: AppEnv
  orderId: string
  providerReference: string
  rawPayload?: Record<string, unknown>
}): Promise<{ transitioned: boolean; orderNumber?: string }> {
  const { db, appEnv, orderId, providerReference, rawPayload } = params

  const [updatedOrder] = await db
    .update(schema.orders)
    .set({
      status: 'paid',
      paidAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(schema.orders.id, orderId), eq(schema.orders.status, 'awaiting_payment')))
    .returning()

  if (!updatedOrder) {
    return { transitioned: false }
  }

  await db
    .update(schema.payments)
    .set({
      status: 'complete',
      ...(rawPayload ? { rawPayload } : {}),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.payments.provider, 'notchpay'),
        eq(schema.payments.providerReference, providerReference),
      ),
    )

  const items = await db
    .select({
      productNumber: schema.orderItems.productNumber,
      name: schema.orderItems.name,
      nameEn: schema.orderItems.nameEn,
      unitPrice: schema.orderItems.unitPrice,
      quantity: schema.orderItems.quantity,
      selectedOptions: schema.orderItems.selectedOptions,
      note: schema.orderItems.note,
    })
    .from(schema.orderItems)
    .where(eq(schema.orderItems.orderId, updatedOrder.id))

  await db
    .insert(schema.deliveries)
    .values({
      merchantId: updatedOrder.merchantId,
      orderId: updatedOrder.id,
      orderNumber: updatedOrder.orderNumber,
      clientPhone: updatedOrder.customerPhone,
      clientName: updatedOrder.customerName,
      address: updatedOrder.customerAddress,
      deliveryLat: updatedOrder.deliveryLat,
      deliveryLng: updatedOrder.deliveryLng,
      scheduledFor: updatedOrder.scheduledFor,
      items: items.map((i) => ({
        productNumber: i.productNumber,
        name: i.name,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
        selectedOptions: i.selectedOptions ?? [],
        note: i.note ?? null,
      })),
      deliveryFee: updatedOrder.deliveryFee,
      total: updatedOrder.total,
      paymentMethod: updatedOrder.paymentMethod,
      status: 'preparing',
    })
    .onConflictDoNothing({
      target: [schema.deliveries.merchantId, schema.deliveries.orderNumber],
    })

  await resetCustomerSessionIdle(db, updatedOrder.merchantId, updatedOrder.customerPhone)

  if (appEnv.APP_ENCRYPTION_KEY) {
    const tenant = await resolveTenantByMerchantId(
      db,
      updatedOrder.merchantId,
      appEnv.APP_ENCRYPTION_KEY,
    )
    if (tenant) {
      const creds: WhatsAppCredentials = {
        phoneNumberId: tenant.whatsapp.phoneNumberId,
        accessToken: tenant.whatsapp.accessToken,
        apiVersion: appEnv.WHATSAPP_API_VERSION,
      }

      const [cust] = await db
        .select({ language: schema.customers.language })
        .from(schema.customers)
        .where(
          and(
            eq(schema.customers.merchantId, tenant.merchant.id),
            eq(schema.customers.phone, updatedOrder.customerPhone),
          ),
        )
        .limit(1)

      const lang = cust?.language === 'en' ? 'en' : 'fr'
      const totalStr = formatPrice(updatedOrder.total, tenant.merchant.currency)

      const clientMsg =
        lang === 'en'
          ? `✅ Payment received! Your order *${updatedOrder.orderNumber}* (${totalStr}) is confirmed and being prepared by *${tenant.merchant.name}*.`
          : `✅ Paiement reçu ! Votre commande *${updatedOrder.orderNumber}* (${totalStr}) est confirmée et en cours de préparation chez *${tenant.merchant.name}*.`

      await Promise.all([
        notifyClientText(creds, updatedOrder.customerPhone, clientMsg),
        notifyMerchantNewOrder(
          creds,
          tenant,
          updatedOrder,
          items.map((i, idx) => ({
            id: `${updatedOrder.id}-${idx}`,
            productNumber: i.productNumber,
            name: i.name,
            nameEn: i.nameEn,
            unitPrice: i.unitPrice,
            quantity: i.quantity,
            selectedOptions: i.selectedOptions ?? [],
            note: i.note ?? null,
          })),
        ),
      ])
    }
  }

  return { transitioned: true, orderNumber: updatedOrder.orderNumber }
}

/**
 * Atomically transitions an `awaiting_payment` order to `payment_failed`, updates payment record,
 * resets customer session, and notifies the client over WhatsApp once.
 */
export async function settleOrderPaymentFailure(params: {
  db: Database
  appEnv: AppEnv
  orderId: string
  providerReference: string
  reason: 'failed' | 'canceled' | 'expired'
  rawPayload?: Record<string, unknown>
}): Promise<{ transitioned: boolean; orderNumber?: string }> {
  const { db, appEnv, orderId, providerReference, reason, rawPayload } = params

  const [updatedOrder] = await db
    .update(schema.orders)
    .set({
      status: 'payment_failed',
      updatedAt: new Date(),
    })
    .where(and(eq(schema.orders.id, orderId), eq(schema.orders.status, 'awaiting_payment')))
    .returning()

  if (!updatedOrder) {
    return { transitioned: false }
  }

  await db
    .update(schema.payments)
    .set({
      status: reason,
      ...(rawPayload ? { rawPayload } : {}),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.payments.provider, 'notchpay'),
        eq(schema.payments.providerReference, providerReference),
      ),
    )

  await resetCustomerSessionIdle(db, updatedOrder.merchantId, updatedOrder.customerPhone)

  if (appEnv.APP_ENCRYPTION_KEY) {
    const tenant = await resolveTenantByMerchantId(
      db,
      updatedOrder.merchantId,
      appEnv.APP_ENCRYPTION_KEY,
    )
    if (tenant) {
      const creds: WhatsAppCredentials = {
        phoneNumberId: tenant.whatsapp.phoneNumberId,
        accessToken: tenant.whatsapp.accessToken,
        apiVersion: appEnv.WHATSAPP_API_VERSION,
      }

      const [cust] = await db
        .select({ language: schema.customers.language })
        .from(schema.customers)
        .where(
          and(
            eq(schema.customers.merchantId, tenant.merchant.id),
            eq(schema.customers.phone, updatedOrder.customerPhone),
          ),
        )
        .limit(1)

      const lang = cust?.language === 'en' ? 'en' : 'fr'
      const clientMsg =
        lang === 'en'
          ? `❌ Payment for order *${updatedOrder.orderNumber}* was ${reason === 'expired' ? 'not completed in time' : reason}. Reply *#menu* whenever you want to place a new order.`
          : `❌ Le paiement pour la commande *${updatedOrder.orderNumber}* a ${reason === 'expired' ? 'expiré' : reason === 'canceled' ? 'été annulé' : 'échoué'}. Répondez *#menu* pour passer une nouvelle commande.`

      await notifyClientText(creds, updatedOrder.customerPhone, clientMsg)
    }
  }

  return { transitioned: true, orderNumber: updatedOrder.orderNumber }
}
