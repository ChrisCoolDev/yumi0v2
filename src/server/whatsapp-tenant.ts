import { and, eq, ne } from 'drizzle-orm'
import { schema, type Database } from '@/db'
import { decryptSecret } from '@/lib/crypto'

export interface ResolvedWhatsAppTenant {
  merchant: {
    id: string
    slug: string
    name: string
    description: string
    currency: string
    language: 'fr' | 'en'
    ownerPhone: string | null
    status: string
    testMode: boolean
    isOpen: boolean
    openingHoursText: string | null
    maxCashOrderAmount: number | null
    requireMomoFirstOrder: boolean
  }
  whatsapp: {
    phoneNumberId: string
    accessToken: string
    wabaId: string | null
    flowId: string | null
  }
  drivers: Array<{
    id: string
    name: string
    phone: string
  }>
  paymentConfig: {
    configured: boolean
    sandbox: boolean
    enabledMethods: { mtn: boolean; orange: boolean; cash: boolean }
    allowPickup: boolean
    allowDelivery: boolean
  }
}

/**
 * Dynamically resolves a merchant tenant from Meta's `phone_number_id`.
 * Returns null if unknown, inactive, or suspended — NEVER falls back to another merchant.
 */
export async function resolveTenantByPhoneNumberId(
  db: Database,
  phoneNumberId: string,
  encryptionKey: string,
): Promise<ResolvedWhatsAppTenant | null> {
  if (!phoneNumberId || !encryptionKey) return null

  const [row] = await db
    .select({
      merchant: schema.merchants,
      wa: schema.whatsappAccounts,
    })
    .from(schema.whatsappAccounts)
    .innerJoin(schema.merchants, eq(schema.whatsappAccounts.merchantId, schema.merchants.id))
    .where(
      and(
        eq(schema.whatsappAccounts.phoneNumberId, phoneNumberId),
        eq(schema.whatsappAccounts.status, 'active'),
        ne(schema.merchants.status, 'suspended'),
      ),
    )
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
