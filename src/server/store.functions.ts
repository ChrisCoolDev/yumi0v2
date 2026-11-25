import { createServerFn } from '@tanstack/react-start'
import { getRequestHeaders } from '@tanstack/react-start/server'
import { env } from 'cloudflare:workers'
import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { createDb, schema } from '@/db'
import { encryptSecret } from '@/lib/crypto'
import { parseEnv } from '@/lib/env'
import {
  saveCategorySchema,
  saveDriverSchema,
  saveNotchPaySchema,
  saveProductSchema,
  saveWhatsAppSchema,
  saveZoneSchema,
  updateStoreProfileSchema,
  validateNotchPaySecrets,
  validateWhatsAppToken,
} from '@/lib/validators'
import { requireMerchantAccess } from './auth-guards'
import { seedDefaultCatalogAndZones } from './seed-merchant'

function getEnvAndDb() {
  const appEnv = parseEnv(env as unknown as Record<string, unknown>)
  if (!appEnv.DATABASE_URL) {
    throw new Error('DATABASE_URL manquant.')
  }
  return { appEnv, db: createDb(appEnv.DATABASE_URL) }
}

const slugInputSchema = z.object({ slug: z.string().min(1) })

export const getStoreOverviewFn = createServerFn({ method: 'GET' })
  .validator((input: unknown) => slugInputSchema.parse(input))
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { db } = getEnvAndDb()

    const [
      [waAccount],
      [payAccount],
      [productStats],
      [zoneStats],
      [driverStats],
      orderStatusRows,
      recentOrders,
    ] = await Promise.all([
      db
        .select({
          phoneNumberId: schema.whatsappAccounts.phoneNumberId,
          wabaId: schema.whatsappAccounts.wabaId,
          displayPhone: schema.whatsappAccounts.displayPhone,
          status: schema.whatsappAccounts.status,
        })
        .from(schema.whatsappAccounts)
        .where(eq(schema.whatsappAccounts.merchantId, merchant.id))
        .limit(1),
      db
        .select({
          publicKey: schema.paymentAccounts.publicKey,
          sandbox: schema.paymentAccounts.sandbox,
          enabledMethods: schema.paymentAccounts.enabledMethods,
          allowPickup: schema.paymentAccounts.allowPickup,
          allowDelivery: schema.paymentAccounts.allowDelivery,
          status: schema.paymentAccounts.status,
        })
        .from(schema.paymentAccounts)
        .where(
          and(
            eq(schema.paymentAccounts.merchantId, merchant.id),
            eq(schema.paymentAccounts.provider, 'notchpay'),
          ),
        )
        .limit(1),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.products)
        .where(eq(schema.products.merchantId, merchant.id)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.deliveryZones)
        .where(eq(schema.deliveryZones.merchantId, merchant.id)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.merchantDrivers)
        .where(
          and(
            eq(schema.merchantDrivers.merchantId, merchant.id),
            eq(schema.merchantDrivers.status, 'active'),
          ),
        ),
      db
        .select({
          status: schema.orders.status,
          count: sql<number>`count(*)::int`,
        })
        .from(schema.orders)
        .where(eq(schema.orders.merchantId, merchant.id))
        .groupBy(schema.orders.status),
      db
        .select({
          id: schema.orders.id,
          orderNumber: schema.orders.orderNumber,
          customerName: schema.orders.customerName,
          customerPhone: schema.orders.customerPhone,
          paymentMethod: schema.orders.paymentMethod,
          status: schema.orders.status,
          total: schema.orders.total,
          isTest: schema.orders.isTest,
          createdAt: schema.orders.createdAt,
        })
        .from(schema.orders)
        .where(eq(schema.orders.merchantId, merchant.id))
        .orderBy(desc(schema.orders.createdAt))
        .limit(10),
    ])

    const statusCountMap = new Map(orderStatusRows.map((r) => [r.status, r.count]))
    const totalOrders = orderStatusRows.reduce((sum, r) => sum + r.count, 0)

    const productsCount = productStats?.count ?? 0
    const zonesCount = zoneStats?.count ?? 0
    const driversCount = driverStats?.count ?? 0

    return {
      merchant: {
        id: merchant.id,
        slug: merchant.slug,
        name: merchant.name,
        description: merchant.description,
        currency: merchant.currency,
        language: merchant.language,
        ownerPhone: merchant.ownerPhone,
        status: merchant.status,
        testMode: merchant.testMode,
      },
      whatsapp: waAccount
        ? {
            configured: true,
            phoneNumberId: waAccount.phoneNumberId,
            wabaId: waAccount.wabaId ?? '',
            displayPhone: waAccount.displayPhone ?? '',
            status: waAccount.status,
          }
        : {
            configured: false,
            phoneNumberId: '',
            wabaId: '',
            displayPhone: '',
            status: 'inactive',
          },
      payment: payAccount
        ? {
            configured: true,
            publicKey: payAccount.publicKey,
            sandbox: payAccount.sandbox,
            enabledMethods: payAccount.enabledMethods,
            allowPickup: payAccount.allowPickup,
            allowDelivery: payAccount.allowDelivery,
            status: payAccount.status,
          }
        : {
            configured: false,
            publicKey: '',
            sandbox: true,
            enabledMethods: { mtn: true, orange: true, cash: true },
            allowPickup: true,
            allowDelivery: true,
            status: 'inactive',
          },
      counts: {
        products: productsCount,
        zones: zonesCount,
        drivers: driversCount,
        orders: {
          all: totalOrders,
          paid: statusCountMap.get('paid') ?? 0,
          awaitingPayment: statusCountMap.get('awaiting_payment') ?? 0,
          cashOnDelivery: statusCountMap.get('cash_on_delivery') ?? 0,
          failed: statusCountMap.get('payment_failed') ?? 0,
        },
      },
      readiness: {
        hasWhatsApp: Boolean(waAccount?.phoneNumberId),
        hasNotchPay: Boolean(payAccount?.publicKey),
        hasCatalog: productsCount > 0,
        hasZones: zonesCount > 0,
        hasDrivers: driversCount > 0,
      },
      recentOrders: recentOrders.map((o) => ({
        ...o,
        createdAt: o.createdAt.toISOString(),
      })),
    }
  })

export const updateStoreProfileFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    updateStoreProfileSchema.extend({ slug: z.string().min(1) }).parse(input),
  )
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug, ['owner'])
    const { db } = getEnvAndDb()

    const [updated] = await db
      .update(schema.merchants)
      .set({
        name: data.name,
        description: data.description,
        currency: data.currency,
        language: data.language,
        ownerPhone: data.ownerPhone,
        testMode: data.testMode,
        updatedAt: new Date(),
      })
      .where(eq(schema.merchants.id, merchant.id))
      .returning()

    return {
      id: updated.id,
      name: updated.name,
      testMode: updated.testMode,
    }
  })

export const toggleStoreTestModeFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z.object({ slug: z.string().min(1), testMode: z.boolean() }).parse(input),
  )
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug, ['owner'])
    const { db } = getEnvAndDb()

    await db
      .update(schema.merchants)
      .set({ testMode: data.testMode, updatedAt: new Date() })
      .where(eq(schema.merchants.id, merchant.id))

    await db
      .update(schema.paymentAccounts)
      .set({ sandbox: data.testMode, updatedAt: new Date() })
      .where(
        and(
          eq(schema.paymentAccounts.merchantId, merchant.id),
          eq(schema.paymentAccounts.provider, 'notchpay'),
        ),
      )

    return { testMode: data.testMode }
  })

export const saveStorePaymentConfigFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => saveNotchPaySchema.extend({ slug: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug, ['owner'])
    const { appEnv, db } = getEnvAndDb()

    const [existing] = await db
      .select()
      .from(schema.paymentAccounts)
      .where(
        and(
          eq(schema.paymentAccounts.merchantId, merchant.id),
          eq(schema.paymentAccounts.provider, 'notchpay'),
        ),
      )
      .limit(1)

    const validation = validateNotchPaySecrets(data, Boolean(existing))
    if (!validation.valid) {
      throw new Error(validation.message)
    }

    if ((data.secretKey || data.webhookHash) && !appEnv.APP_ENCRYPTION_KEY) {
      throw new Error('APP_ENCRYPTION_KEY manquant pour chiffrer les cles NotchPay.')
    }

    const secretKeyEnc = data.secretKey
      ? await encryptSecret(data.secretKey, appEnv.APP_ENCRYPTION_KEY)
      : existing!.secretKeyEnc

    const webhookHashEnc = data.webhookHash
      ? await encryptSecret(data.webhookHash, appEnv.APP_ENCRYPTION_KEY)
      : existing!.webhookHashEnc

    await db
      .insert(schema.paymentAccounts)
      .values({
        merchantId: merchant.id,
        provider: 'notchpay',
        publicKey: data.publicKey,
        secretKeyEnc,
        webhookHashEnc,
        sandbox: data.sandbox,
        enabledMethods: data.enabledMethods,
        allowPickup: data.allowPickup,
        allowDelivery: data.allowDelivery,
        status: 'active',
      })
      .onConflictDoUpdate({
        target: [schema.paymentAccounts.merchantId, schema.paymentAccounts.provider],
        set: {
          publicKey: data.publicKey,
          secretKeyEnc,
          webhookHashEnc,
          sandbox: data.sandbox,
          enabledMethods: data.enabledMethods,
          allowPickup: data.allowPickup,
          allowDelivery: data.allowDelivery,
          status: 'active',
          updatedAt: new Date(),
        },
      })

    if (merchant.status === 'onboarding') {
      await db
        .update(schema.merchants)
        .set({ status: 'active', testMode: data.sandbox, updatedAt: new Date() })
        .where(eq(schema.merchants.id, merchant.id))
    }

    return { success: true }
  })

export const saveStoreWhatsAppConfigFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => saveWhatsAppSchema.extend({ slug: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug, ['owner'])
    const { appEnv, db } = getEnvAndDb()

    const [existing] = await db
      .select()
      .from(schema.whatsappAccounts)
      .where(eq(schema.whatsappAccounts.merchantId, merchant.id))
      .limit(1)

    const check = validateWhatsAppToken(data, Boolean(existing))
    if (!check.valid) {
      throw new Error(check.message)
    }

    if (data.accessToken && !appEnv.APP_ENCRYPTION_KEY) {
      throw new Error('APP_ENCRYPTION_KEY manquant pour chiffrer le token WhatsApp.')
    }

    const accessTokenEnc = data.accessToken
      ? await encryptSecret(data.accessToken, appEnv.APP_ENCRYPTION_KEY)
      : existing!.accessTokenEnc

    if (existing) {
      await db
        .update(schema.whatsappAccounts)
        .set({
          phoneNumberId: data.phoneNumberId,
          accessTokenEnc,
          wabaId: data.wabaId || null,
          displayPhone: data.displayPhone || null,
          status: 'active',
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(schema.whatsappAccounts.id, existing.id),
            eq(schema.whatsappAccounts.merchantId, merchant.id),
          ),
        )
    } else {
      await db.insert(schema.whatsappAccounts).values({
        merchantId: merchant.id,
        phoneNumberId: data.phoneNumberId,
        accessTokenEnc,
        wabaId: data.wabaId || null,
        displayPhone: data.displayPhone || null,
        status: 'active',
      })
    }

    return { success: true }
  })

// ─── Catalog CRUD ─────────────────────────────────────────────────────────────

export const getStoreCatalogFn = createServerFn({ method: 'GET' })
  .validator((input: unknown) => slugInputSchema.parse(input))
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { db } = getEnvAndDb()

    const [categories, products] = await Promise.all([
      db
        .select()
        .from(schema.productCategories)
        .where(eq(schema.productCategories.merchantId, merchant.id))
        .orderBy(asc(schema.productCategories.sortOrder), asc(schema.productCategories.name)),
      db
        .select()
        .from(schema.products)
        .where(eq(schema.products.merchantId, merchant.id))
        .orderBy(asc(schema.products.sortOrder), asc(schema.products.productNumber)),
    ])

    const byCat = new Map<string, typeof products>()
    for (const p of products) {
      const list = byCat.get(p.categoryId) ?? []
      list.push(p)
      byCat.set(p.categoryId, list)
    }

    return categories.map((cat) => ({
      id: cat.id,
      name: cat.name,
      nameEn: cat.nameEn ?? '',
      sortOrder: cat.sortOrder,
      products: (byCat.get(cat.id) ?? []).map((p) => ({
        id: p.id,
        categoryId: p.categoryId,
        productNumber: p.productNumber,
        name: p.name,
        nameEn: p.nameEn ?? '',
        description: p.description ?? '',
        price: p.price,
        isActive: p.isActive,
        sortOrder: p.sortOrder,
      })),
    }))
  })

export const saveCategoryFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => saveCategorySchema.extend({ slug: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { db } = getEnvAndDb()

    if (data.id) {
      const [updated] = await db
        .update(schema.productCategories)
        .set({
          name: data.name,
          nameEn: data.nameEn || null,
          sortOrder: data.sortOrder,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(schema.productCategories.id, data.id),
            eq(schema.productCategories.merchantId, merchant.id),
          ),
        )
        .returning()

      if (!updated) throw new Error('Categorie introuvable.')
      return updated
    }

    const [created] = await db
      .insert(schema.productCategories)
      .values({
        merchantId: merchant.id,
        name: data.name,
        nameEn: data.nameEn || null,
        sortOrder: data.sortOrder,
      })
      .returning()

    return created
  })

export const deleteCategoryFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z.object({ slug: z.string().min(1), categoryId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { db } = getEnvAndDb()

    const [deleted] = await db
      .delete(schema.productCategories)
      .where(
        and(
          eq(schema.productCategories.id, data.categoryId),
          eq(schema.productCategories.merchantId, merchant.id),
        ),
      )
      .returning({ id: schema.productCategories.id })

    if (!deleted) throw new Error('Categorie introuvable.')
    return { success: true }
  })

export const saveProductFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => saveProductSchema.extend({ slug: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { db } = getEnvAndDb()

    const [cat] = await db
      .select({ id: schema.productCategories.id })
      .from(schema.productCategories)
      .where(
        and(
          eq(schema.productCategories.id, data.categoryId),
          eq(schema.productCategories.merchantId, merchant.id),
        ),
      )
      .limit(1)

    if (!cat) {
      throw new Error('Categorie invalide pour ce commerce.')
    }

    if (data.id) {
      const [updated] = await db
        .update(schema.products)
        .set({
          categoryId: data.categoryId,
          ...(data.productNumber ? { productNumber: data.productNumber } : {}),
          name: data.name,
          nameEn: data.nameEn || null,
          description: data.description || null,
          price: data.price,
          isActive: data.isActive,
          sortOrder: data.sortOrder,
          updatedAt: new Date(),
        })
        .where(and(eq(schema.products.id, data.id), eq(schema.products.merchantId, merchant.id)))
        .returning()

      if (!updated) throw new Error('Produit introuvable.')
      return updated
    }

    let nextNumber = data.productNumber
    if (!nextNumber) {
      const [maxRow] = await db
        .select({ maxNum: sql<number>`coalesce(max(${schema.products.productNumber}), 0)::int` })
        .from(schema.products)
        .where(eq(schema.products.merchantId, merchant.id))
      nextNumber = (maxRow?.maxNum ?? 0) + 1
    }

    const [created] = await db
      .insert(schema.products)
      .values({
        merchantId: merchant.id,
        categoryId: data.categoryId,
        productNumber: nextNumber,
        name: data.name,
        nameEn: data.nameEn || null,
        description: data.description || null,
        price: data.price,
        isActive: data.isActive,
        sortOrder: data.sortOrder,
      })
      .returning()

    return created
  })

export const deleteProductFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z.object({ slug: z.string().min(1), productId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { db } = getEnvAndDb()

    const [deleted] = await db
      .delete(schema.products)
      .where(and(eq(schema.products.id, data.productId), eq(schema.products.merchantId, merchant.id)))
      .returning({ id: schema.products.id })

    if (!deleted) throw new Error('Produit introuvable.')
    return { success: true }
  })

export const seedStoreCatalogFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => slugInputSchema.parse(input))
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { db } = getEnvAndDb()
    await seedDefaultCatalogAndZones(db, merchant.id, { catalog: true, zones: false })
    return { success: true }
  })

// ─── Delivery Zones & Drivers CRUD ────────────────────────────────────────────

export const getStoreDeliveryFn = createServerFn({ method: 'GET' })
  .validator((input: unknown) => slugInputSchema.parse(input))
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { db } = getEnvAndDb()

    const [zones, drivers] = await Promise.all([
      db
        .select()
        .from(schema.deliveryZones)
        .where(eq(schema.deliveryZones.merchantId, merchant.id))
        .orderBy(
          asc(schema.deliveryZones.quarter),
          asc(schema.deliveryZones.sortOrder),
          asc(schema.deliveryZones.name),
        ),
      db
        .select()
        .from(schema.merchantDrivers)
        .where(eq(schema.merchantDrivers.merchantId, merchant.id))
        .orderBy(asc(schema.merchantDrivers.createdAt)),
    ])

    return {
      zones: zones.map((zRow) => ({
        id: zRow.id,
        quarter: zRow.quarter,
        zoneNumber: zRow.zoneNumber,
        name: zRow.name,
        price: zRow.price,
        isActive: zRow.isActive,
        sortOrder: zRow.sortOrder,
      })),
      drivers: drivers.map((d) => ({
        id: d.id,
        name: d.name,
        phone: d.phone,
        status: d.status,
      })),
    }
  })

export const saveZoneFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => saveZoneSchema.extend({ slug: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { db } = getEnvAndDb()

    if (data.id) {
      const [updated] = await db
        .update(schema.deliveryZones)
        .set({
          quarter: data.quarter,
          name: data.name,
          price: data.price,
          isActive: data.isActive,
          sortOrder: data.sortOrder,
          updatedAt: new Date(),
        })
        .where(
          and(eq(schema.deliveryZones.id, data.id), eq(schema.deliveryZones.merchantId, merchant.id)),
        )
        .returning()

      if (!updated) throw new Error('Zone introuvable.')
      return updated
    }

    let nextNum = data.zoneNumber
    if (!nextNum) {
      const [maxRow] = await db
        .select({ maxNum: sql<number>`coalesce(max(${schema.deliveryZones.zoneNumber}), 0)::int` })
        .from(schema.deliveryZones)
        .where(eq(schema.deliveryZones.merchantId, merchant.id))
      nextNum = (maxRow?.maxNum ?? 0) + 1
    }

    const [created] = await db
      .insert(schema.deliveryZones)
      .values({
        merchantId: merchant.id,
        quarter: data.quarter,
        zoneNumber: nextNum,
        name: data.name,
        price: data.price,
        isActive: data.isActive,
        sortOrder: data.sortOrder,
      })
      .returning()

    return created
  })

export const deleteZoneFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z.object({ slug: z.string().min(1), zoneId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { db } = getEnvAndDb()

    const [deleted] = await db
      .delete(schema.deliveryZones)
      .where(
        and(eq(schema.deliveryZones.id, data.zoneId), eq(schema.deliveryZones.merchantId, merchant.id)),
      )
      .returning({ id: schema.deliveryZones.id })

    if (!deleted) throw new Error('Zone introuvable.')
    return { success: true }
  })

export const seedStoreZonesFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => slugInputSchema.parse(input))
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { db } = getEnvAndDb()
    await seedDefaultCatalogAndZones(db, merchant.id, { catalog: false, zones: true })
    return { success: true }
  })

export const saveDriverFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => saveDriverSchema.extend({ slug: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { db } = getEnvAndDb()

    if (data.id) {
      const [updated] = await db
        .update(schema.merchantDrivers)
        .set({
          name: data.name,
          phone: data.phone,
          status: data.status,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(schema.merchantDrivers.id, data.id),
            eq(schema.merchantDrivers.merchantId, merchant.id),
          ),
        )
        .returning()

      if (!updated) throw new Error('Livreur introuvable.')
      return updated
    }

    const [created] = await db
      .insert(schema.merchantDrivers)
      .values({
        merchantId: merchant.id,
        name: data.name,
        phone: data.phone,
        status: data.status,
      })
      .onConflictDoUpdate({
        target: [schema.merchantDrivers.merchantId, schema.merchantDrivers.phone],
        set: {
          name: data.name,
          status: data.status,
          updatedAt: new Date(),
        },
      })
      .returning()

    return created
  })

export const deleteDriverFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z.object({ slug: z.string().min(1), driverId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { db } = getEnvAndDb()

    const [deleted] = await db
      .delete(schema.merchantDrivers)
      .where(
        and(
          eq(schema.merchantDrivers.id, data.driverId),
          eq(schema.merchantDrivers.merchantId, merchant.id),
        ),
      )
      .returning({ id: schema.merchantDrivers.id })

    if (!deleted) throw new Error('Livreur introuvable.')
    return { success: true }
  })

export const getStoreWebhookEventsFn = createServerFn({ method: 'GET' })
  .validator((input: unknown) => slugInputSchema.parse(input))
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { appEnv, db } = getEnvAndDb()

    const rows = await db
      .select()
      .from(schema.webhookEvents)
      .where(eq(schema.webhookEvents.merchantId, merchant.id))
      .orderBy(desc(schema.webhookEvents.createdAt))
      .limit(50)

    const baseUrl = (appEnv.BETTER_AUTH_URL || 'http://localhost:3000').replace(/\/$/, '')

    return {
      endpoints: {
        whatsapp: `${baseUrl}/api/webhooks/whatsapp`,
        notchpay: `${baseUrl}/api/webhooks/notchpay`,
      },
      events: rows.map((row) => ({
        id: row.id,
        provider: row.provider,
        externalId: row.externalId,
        eventType: row.eventType,
        signatureValid: row.signatureValid,
        status: row.status,
        errorMessage: row.errorMessage,
        payloadJson: JSON.stringify(row.payload, null, 2),
        processedAt: row.processedAt ? row.processedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
      })),
    }
  })
