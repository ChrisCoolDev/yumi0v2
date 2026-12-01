import { createServerFn } from '@tanstack/react-start'
import { getRequestHeaders } from '@tanstack/react-start/server'
import { env } from 'cloudflare:workers'
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { createDb, schema } from '@/db'
import { encryptSecret } from '@/lib/crypto'
import { parseEnv } from '@/lib/env'
import { assertTenantOwnedMediaUrl } from '@/lib/media-storage'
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
import { notifyClientText, notifyDriverAssigned } from './bot/notifications'
import { resolveTenantByMerchantId } from './payments/settlement'
import type { WhatsAppCredentials } from './providers/whatsapp'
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
          flowId: schema.whatsappAccounts.flowId,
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
        isOpen: merchant.isOpen,
        openingHoursText: merchant.openingHoursText ?? '',
        coverImageUrl: merchant.coverImageUrl ?? '',
        logoImageUrl: merchant.logoImageUrl ?? '',
        addressText: merchant.addressText ?? '',
        deliveryTimeText: merchant.deliveryTimeText ?? '',
        maxCashOrderAmount: merchant.maxCashOrderAmount ?? null,
        requireMomoFirstOrder: merchant.requireMomoFirstOrder,
      },
      whatsapp: waAccount
        ? {
            configured: true,
            phoneNumberId: waAccount.phoneNumberId,
            wabaId: waAccount.wabaId ?? '',
            displayPhone: waAccount.displayPhone ?? '',
            flowId: waAccount.flowId ?? '',
            status: waAccount.status,
          }
        : {
            configured: false,
            phoneNumberId: '',
            wabaId: '',
            displayPhone: '',
            flowId: '',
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
          paid:
            (statusCountMap.get('paid') ?? 0) +
            (statusCountMap.get('ready') ?? 0) +
            (statusCountMap.get('delivering') ?? 0) +
            (statusCountMap.get('delivered') ?? 0),
          awaitingPayment: statusCountMap.get('awaiting_payment') ?? 0,
          cashOnDelivery:
            (statusCountMap.get('confirmed') ?? 0) + (statusCountMap.get('cash_on_delivery') ?? 0),
          failed:
            (statusCountMap.get('payment_failed') ?? 0) + (statusCountMap.get('cancelled') ?? 0),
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

    assertTenantOwnedMediaUrl(data.coverImageUrl, merchant.id)
    assertTenantOwnedMediaUrl(data.logoImageUrl, merchant.id)

    const [updated] = await db
      .update(schema.merchants)
      .set({
        name: data.name,
        description: data.description,
        currency: data.currency,
        language: data.language,
        ownerPhone: data.ownerPhone,
        testMode: data.testMode,
        isOpen: data.isOpen,
        openingHoursText: data.openingHoursText || null,
        coverImageUrl: data.coverImageUrl || null,
        logoImageUrl: data.logoImageUrl || null,
        addressText: data.addressText || null,
        deliveryTimeText: data.deliveryTimeText || null,
        maxCashOrderAmount: data.maxCashOrderAmount ?? null,
        requireMomoFirstOrder: data.requireMomoFirstOrder,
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
          flowId: data.flowId || null,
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
        flowId: data.flowId || null,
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
      icon: cat.icon ?? '',
      imageUrl: cat.imageUrl ?? '',
      imageThumbBase64: cat.imageThumbBase64 ?? '',
      sortOrder: cat.sortOrder,
      products: (byCat.get(cat.id) ?? []).map((p) => ({
        id: p.id,
        categoryId: p.categoryId,
        productNumber: p.productNumber,
        name: p.name,
        nameEn: p.nameEn ?? '',
        description: p.description ?? '',
        price: p.price,
        originalPrice: p.originalPrice ?? null,
        isFeatured: p.isFeatured,
        promoBadge: p.promoBadge ?? '',
        imageUrl: p.imageUrl ?? '',
        imageThumbBase64: p.imageThumbBase64 ?? '',
        options: p.options ?? [],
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

    assertTenantOwnedMediaUrl(data.imageUrl, merchant.id)

    if (data.id) {
      const [updated] = await db
        .update(schema.productCategories)
        .set({
          name: data.name,
          nameEn: data.nameEn || null,
          icon: data.icon || null,
          imageUrl: data.imageUrl || null,
          imageThumbBase64: data.imageThumbBase64 || null,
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
        icon: data.icon || null,
        imageUrl: data.imageUrl || null,
        imageThumbBase64: data.imageThumbBase64 || null,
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

    assertTenantOwnedMediaUrl(data.imageUrl, merchant.id)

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
          originalPrice: data.originalPrice ?? null,
          isFeatured: data.isFeatured,
          promoBadge: data.promoBadge || null,
          imageUrl: data.imageUrl || null,
          imageThumbBase64: data.imageThumbBase64 || null,
          options: data.options ?? [],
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
        originalPrice: data.originalPrice ?? null,
        isFeatured: data.isFeatured,
        promoBadge: data.promoBadge || null,
        imageUrl: data.imageUrl || null,
        imageThumbBase64: data.imageThumbBase64 || null,
        options: data.options ?? [],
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
        whatsappFlow: `${baseUrl}/api/webhooks/whatsapp-flow`,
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

async function buildWhatsAppContextForMerchant(
  db: ReturnType<typeof createDb>,
  merchantId: string,
  appEnv: ReturnType<typeof parseEnv>,
) {
  if (!appEnv.APP_ENCRYPTION_KEY) return null
  const tenant = await resolveTenantByMerchantId(db, merchantId, appEnv.APP_ENCRYPTION_KEY)
  if (!tenant) return null

  const creds: WhatsAppCredentials = {
    phoneNumberId: tenant.whatsapp.phoneNumberId,
    accessToken: tenant.whatsapp.accessToken,
    apiVersion: appEnv.WHATSAPP_API_VERSION,
  }
  return { tenant, creds }
}

export const getStoreOrdersFn = createServerFn({ method: 'GET' })
  .validator((input: unknown) => slugInputSchema.parse(input))
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { db } = getEnvAndDb()

    const [ordersList, activeDrivers] = await Promise.all([
      db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.merchantId, merchant.id))
        .orderBy(desc(schema.orders.createdAt))
        .limit(150),
      db
        .select({
          id: schema.merchantDrivers.id,
          name: schema.merchantDrivers.name,
          phone: schema.merchantDrivers.phone,
        })
        .from(schema.merchantDrivers)
        .where(
          and(
            eq(schema.merchantDrivers.merchantId, merchant.id),
            eq(schema.merchantDrivers.status, 'active'),
          ),
        )
        .orderBy(asc(schema.merchantDrivers.name)),
    ])

    const orderIds = ordersList.map((o) => o.id)
    const [itemsRows, deliveryRows, paymentRows] =
      orderIds.length > 0
        ? await Promise.all([
            db
              .select()
              .from(schema.orderItems)
              .where(inArray(schema.orderItems.orderId, orderIds)),
            db
              .select()
              .from(schema.deliveries)
              .where(eq(schema.deliveries.merchantId, merchant.id)),
            db
              .select()
              .from(schema.payments)
              .where(eq(schema.payments.merchantId, merchant.id)),
          ])
        : [[], [], []]

    const itemsByOrder = new Map<
      string,
      Array<{
        id: string
        productNumber: number
        name: string
        unitPrice: number
        quantity: number
        subtotal: number
        selectedOptions: (typeof itemsRows)[number]['selectedOptions']
        note: string | null
      }>
    >()
    for (const item of itemsRows) {
      const list = itemsByOrder.get(item.orderId) ?? []
      list.push({
        id: item.id,
        productNumber: item.productNumber,
        name: item.name,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        subtotal: item.subtotal,
        selectedOptions: item.selectedOptions ?? [],
        note: item.note ?? null,
      })
      itemsByOrder.set(item.orderId, list)
    }

    const deliveryByOrderId = new Map<string, (typeof deliveryRows)[number]>()
    const deliveryByOrderNum = new Map<string, (typeof deliveryRows)[number]>()
    for (const d of deliveryRows) {
      if (d.orderId) deliveryByOrderId.set(d.orderId, d)
      deliveryByOrderNum.set(d.orderNumber, d)
    }

    const paymentByOrderId = new Map<string, (typeof paymentRows)[number]>()
    for (const p of paymentRows) {
      if (p.orderId) paymentByOrderId.set(p.orderId, p)
    }

    const orders = ordersList.map((o) => {
      const delivery = deliveryByOrderId.get(o.id) ?? deliveryByOrderNum.get(o.orderNumber)
      const payment = paymentByOrderId.get(o.id)
      return {
        id: o.id,
        orderNumber: o.orderNumber,
        customerPhone: o.customerPhone,
        customerName: o.customerName ?? 'Client',
        customerPaymentPhone: o.customerPaymentPhone,
        customerAddress: o.customerAddress,
        deliveryLat: o.deliveryLat,
        deliveryLng: o.deliveryLng,
        scheduledFor: o.scheduledFor,
        collectionMode: o.collectionMode,
        status: o.status,
        paymentMethod: o.paymentMethod ?? 'cash',
        paymentReference: o.paymentReference,
        paymentStatus: payment?.status ?? null,
        deliveryFee: o.deliveryFee,
        subtotal: o.subtotal,
        total: o.total,
        isTest: o.isTest,
        paidAt: o.paidAt ? o.paidAt.toISOString() : null,
        createdAt: o.createdAt.toISOString(),
        delivery: delivery
          ? {
              id: delivery.id,
              status: delivery.status,
              driverName: delivery.driverName,
              driverPhone: delivery.driverPhone,
            }
          : null,
        items: itemsByOrder.get(o.id) ?? [],
      }
    })

    const kpi = {
      all: orders.length,
      paid: orders.filter((o) => o.status === 'paid' || Boolean(o.paidAt)).length,
      awaitingPayment: orders.filter((o) => o.status === 'awaiting_payment').length,
      cash: orders.filter((o) => o.paymentMethod === 'cash' && o.status !== 'cancelled').length,
      inProgressOrDelivered: orders.filter(
        (o) =>
          o.status === 'ready' || o.status === 'delivering' || o.status === 'delivered',
      ).length,
      failedOrCancelled: orders.filter(
        (o) => o.status === 'payment_failed' || o.status === 'cancelled',
      ).length,
    }

    return {
      merchant: {
        id: merchant.id,
        slug: merchant.slug,
        name: merchant.name,
        currency: merchant.currency,
        testMode: merchant.testMode,
      },
      drivers: activeDrivers,
      kpi,
      orders,
    }
  })

const orderActionSchema = z.object({
  slug: z.string().min(1),
  orderId: z.string().uuid(),
})

export const markStoreOrderReadyFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => orderActionSchema.parse(input))
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { appEnv, db } = getEnvAndDb()

    const [order] = await db
      .select()
      .from(schema.orders)
      .where(and(eq(schema.orders.id, data.orderId), eq(schema.orders.merchantId, merchant.id)))
      .limit(1)

    if (!order) throw new Error('Commande introuvable.')
    if (order.status === 'cancelled' || order.status === 'delivered') {
      throw new Error('Action impossible pour ce statut de commande.')
    }

    await db
      .update(schema.orders)
      .set({ status: 'ready', updatedAt: new Date() })
      .where(eq(schema.orders.id, order.id))

    const waCtx = await buildWhatsAppContextForMerchant(db, merchant.id, appEnv)
    const autoDriver =
      order.collectionMode === 'delivery' && waCtx && waCtx.tenant.drivers.length > 0
        ? waCtx.tenant.drivers[0]
        : null

    const [existingDelivery] = await db
      .select()
      .from(schema.deliveries)
      .where(
        and(
          eq(schema.deliveries.merchantId, merchant.id),
          eq(schema.deliveries.orderNumber, order.orderNumber),
        ),
      )
      .limit(1)

    let deliveryRecord = existingDelivery
    if (existingDelivery) {
      const shouldAssign = Boolean(autoDriver && !existingDelivery.driverPhone)
      const [updated] = await db
        .update(schema.deliveries)
        .set({
          status: 'ready',
          ...(shouldAssign && autoDriver
            ? { driverName: autoDriver.name, driverPhone: autoDriver.phone }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(schema.deliveries.id, existingDelivery.id))
        .returning()
      deliveryRecord = updated ?? existingDelivery
    } else {
      const orderItems = await db
        .select()
        .from(schema.orderItems)
        .where(eq(schema.orderItems.orderId, order.id))
      const [created] = await db
        .insert(schema.deliveries)
        .values({
          merchantId: merchant.id,
          orderId: order.id,
          orderNumber: order.orderNumber,
          clientPhone: order.customerPhone,
          clientName: order.customerName,
          address: order.customerAddress,
          deliveryLat: order.deliveryLat,
          deliveryLng: order.deliveryLng,
          scheduledFor: order.scheduledFor,
          items: orderItems.map((i) => ({
            productNumber: i.productNumber,
            name: i.name,
            unitPrice: i.unitPrice,
            quantity: i.quantity,
            selectedOptions: i.selectedOptions ?? [],
            note: i.note ?? null,
          })),
          deliveryFee: order.deliveryFee,
          total: order.total,
          paymentMethod: order.paymentMethod,
          status: 'ready',
          driverName: autoDriver?.name ?? null,
          driverPhone: autoDriver?.phone ?? null,
        })
        .returning()
      deliveryRecord = created
    }

    if (waCtx) {
      await notifyClientText(
        waCtx.creds,
        order.customerPhone,
        order.collectionMode === 'pickup'
          ? `✅ Votre commande *${order.orderNumber}* chez *${merchant.name}* est prête pour le retrait !`
          : `✅ Votre commande *${order.orderNumber}* chez *${merchant.name}* est prête et va être remise au livreur !`,
      )

      if (deliveryRecord && deliveryRecord.driverPhone && autoDriver && !existingDelivery?.driverPhone) {
        await notifyDriverAssigned(waCtx.creds, deliveryRecord.driverPhone, waCtx.tenant, deliveryRecord)
      }
    }

    return { success: true }
  })

export const assignStoreOrderDriverFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    orderActionSchema.extend({ driverId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { appEnv, db } = getEnvAndDb()

    const [[order], [driver]] = await Promise.all([
      db
        .select()
        .from(schema.orders)
        .where(and(eq(schema.orders.id, data.orderId), eq(schema.orders.merchantId, merchant.id)))
        .limit(1),
      db
        .select()
        .from(schema.merchantDrivers)
        .where(
          and(
            eq(schema.merchantDrivers.id, data.driverId),
            eq(schema.merchantDrivers.merchantId, merchant.id),
          ),
        )
        .limit(1),
    ])

    if (!order) throw new Error('Commande introuvable.')
    if (!driver) throw new Error('Livreur introuvable.')

    const [existingDelivery] = await db
      .select()
      .from(schema.deliveries)
      .where(
        and(
          eq(schema.deliveries.merchantId, merchant.id),
          eq(schema.deliveries.orderNumber, order.orderNumber),
        ),
      )
      .limit(1)

    let deliveryRecord = existingDelivery
    if (existingDelivery) {
      const [updated] = await db
        .update(schema.deliveries)
        .set({
          driverName: driver.name,
          driverPhone: driver.phone,
          updatedAt: new Date(),
        })
        .where(eq(schema.deliveries.id, existingDelivery.id))
        .returning()
      deliveryRecord = updated ?? existingDelivery
    } else {
      const orderItems = await db
        .select()
        .from(schema.orderItems)
        .where(eq(schema.orderItems.orderId, order.id))
      const [created] = await db
        .insert(schema.deliveries)
        .values({
          merchantId: merchant.id,
          orderId: order.id,
          orderNumber: order.orderNumber,
          clientPhone: order.customerPhone,
          clientName: order.customerName,
          address: order.customerAddress,
          deliveryLat: order.deliveryLat,
          deliveryLng: order.deliveryLng,
          scheduledFor: order.scheduledFor,
          items: orderItems.map((i) => ({
            productNumber: i.productNumber,
            name: i.name,
            unitPrice: i.unitPrice,
            quantity: i.quantity,
            selectedOptions: i.selectedOptions ?? [],
            note: i.note ?? null,
          })),
          deliveryFee: order.deliveryFee,
          total: order.total,
          paymentMethod: order.paymentMethod,
          status: order.status === 'ready' ? 'ready' : 'preparing',
          driverName: driver.name,
          driverPhone: driver.phone,
        })
        .returning()
      deliveryRecord = created
    }

    const waCtx = await buildWhatsAppContextForMerchant(db, merchant.id, appEnv)
    if (waCtx && deliveryRecord) {
      await Promise.all([
        notifyDriverAssigned(waCtx.creds, driver.phone, waCtx.tenant, deliveryRecord),
        notifyClientText(
          waCtx.creds,
          order.customerPhone,
          `🛵 Le livreur *${driver.name}* a été assigné à votre commande *${order.orderNumber}*.`,
        ),
      ])
    }

    return { success: true }
  })

export const markStoreOrderDeliveredFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => orderActionSchema.parse(input))
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { appEnv, db } = getEnvAndDb()

    const [existingOrder] = await db
      .select()
      .from(schema.orders)
      .where(and(eq(schema.orders.id, data.orderId), eq(schema.orders.merchantId, merchant.id)))
      .limit(1)

    if (!existingOrder) throw new Error('Commande introuvable.')

    const [order] = await db
      .update(schema.orders)
      .set({ status: 'delivered', updatedAt: new Date() })
      .where(and(eq(schema.orders.id, data.orderId), eq(schema.orders.merchantId, merchant.id)))
      .returning()

    if (!order) throw new Error('Commande introuvable.')

    await db
      .update(schema.deliveries)
      .set({ status: 'delivered', updatedAt: new Date() })
      .where(
        and(
          eq(schema.deliveries.merchantId, merchant.id),
          eq(schema.deliveries.orderNumber, order.orderNumber),
        ),
      )

    if (existingOrder.status !== 'delivered') {
      await db
        .update(schema.customers)
        .set({
          completedOrdersCount: sql`${schema.customers.completedOrdersCount} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(schema.customers.merchantId, merchant.id),
            eq(schema.customers.phone, order.customerPhone),
          ),
        )
    }

    const waCtx = await buildWhatsAppContextForMerchant(db, merchant.id, appEnv)
    if (waCtx) {
      await notifyClientText(
        waCtx.creds,
        order.customerPhone,
        `🎉 Merci ! Votre commande *${order.orderNumber}* chez *${merchant.name}* est livrée.`,
      )
    }

    return { success: true }
  })

export const cancelStoreOrderFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => orderActionSchema.parse(input))
  .handler(async ({ data }) => {
    const { merchant } = await requireMerchantAccess(getRequestHeaders(), data.slug)
    const { db } = getEnvAndDb()

    const [order] = await db
      .select()
      .from(schema.orders)
      .where(and(eq(schema.orders.id, data.orderId), eq(schema.orders.merchantId, merchant.id)))
      .limit(1)

    if (!order) throw new Error('Commande introuvable.')
    if (order.status === 'delivered') {
      throw new Error("Impossible d'annuler une commande déjà livrée.")
    }

    await db
      .update(schema.orders)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(eq(schema.orders.id, order.id))

    await db
      .update(schema.deliveries)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(
        and(
          eq(schema.deliveries.merchantId, merchant.id),
          eq(schema.deliveries.orderNumber, order.orderNumber),
        ),
      )

    return { success: true }
  })
