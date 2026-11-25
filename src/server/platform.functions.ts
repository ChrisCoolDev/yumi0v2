import { createServerFn } from '@tanstack/react-start'
import { getRequestHeaders } from '@tanstack/react-start/server'
import { env } from 'cloudflare:workers'
import { desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { createDb, schema } from '@/db'
import { encryptSecret, generateSecureToken, sha256Hex } from '@/lib/crypto'
import { parseEnv } from '@/lib/env'
import { createInvitationSchema, createMerchantSchema } from '@/lib/validators'
import { requirePlatformAdmin } from './auth-guards'
import { seedDefaultCatalogAndZones } from './seed-merchant'

function getConfiguredDb() {
  const appEnv = parseEnv(env as unknown as Record<string, unknown>)
  if (!appEnv.DATABASE_URL) {
    throw new Error('DATABASE_URL manquant.')
  }
  return { appEnv, db: createDb(appEnv.DATABASE_URL) }
}

export const listPlatformMerchantsFn = createServerFn({ method: 'GET' }).handler(async () => {
  await requirePlatformAdmin(getRequestHeaders())
  const { db } = getConfiguredDb()

  const merchants = await db
    .select()
    .from(schema.merchants)
    .orderBy(desc(schema.merchants.createdAt))

  const [waRows, payRows, productCounts, driverCounts, orderCounts] = await Promise.all([
    db
      .select({
        merchantId: schema.whatsappAccounts.merchantId,
        phoneNumberId: schema.whatsappAccounts.phoneNumberId,
        displayPhone: schema.whatsappAccounts.displayPhone,
        status: schema.whatsappAccounts.status,
      })
      .from(schema.whatsappAccounts),
    db
      .select({
        merchantId: schema.paymentAccounts.merchantId,
        publicKey: schema.paymentAccounts.publicKey,
        sandbox: schema.paymentAccounts.sandbox,
        status: schema.paymentAccounts.status,
      })
      .from(schema.paymentAccounts),
    db
      .select({
        merchantId: schema.products.merchantId,
        count: sql<number>`count(*)::int`,
      })
      .from(schema.products)
      .groupBy(schema.products.merchantId),
    db
      .select({
        merchantId: schema.merchantDrivers.merchantId,
        count: sql<number>`count(*)::int`,
      })
      .from(schema.merchantDrivers)
      .groupBy(schema.merchantDrivers.merchantId),
    db
      .select({
        merchantId: schema.orders.merchantId,
        count: sql<number>`count(*)::int`,
      })
      .from(schema.orders)
      .groupBy(schema.orders.merchantId),
  ])

  const waMap = new Map(waRows.map((r) => [r.merchantId, r]))
  const payMap = new Map(payRows.map((r) => [r.merchantId, r]))
  const prodMap = new Map(productCounts.map((r) => [r.merchantId, r.count]))
  const drvMap = new Map(driverCounts.map((r) => [r.merchantId, r.count]))
  const ordMap = new Map(orderCounts.map((r) => [r.merchantId, r.count]))

  const items = merchants.map((m) => {
    const wa = waMap.get(m.id)
    const pay = payMap.get(m.id)
    return {
      id: m.id,
      slug: m.slug,
      name: m.name,
      description: m.description,
      currency: m.currency,
      language: m.language,
      ownerPhone: m.ownerPhone,
      status: m.status,
      testMode: m.testMode,
      createdAt: m.createdAt.toISOString(),
      whatsappConfigured: Boolean(wa?.phoneNumberId),
      phoneNumberId: wa?.phoneNumberId ?? null,
      displayPhone: wa?.displayPhone ?? null,
      notchpayConfigured: Boolean(pay?.publicKey),
      notchpaySandbox: pay?.sandbox ?? true,
      productsCount: prodMap.get(m.id) ?? 0,
      driversCount: drvMap.get(m.id) ?? 0,
      ordersCount: ordMap.get(m.id) ?? 0,
    }
  })

  return {
    merchants: items,
    stats: {
      total: items.length,
      active: items.filter((m) => m.status === 'active').length,
      onboarding: items.filter((m) => m.status === 'onboarding').length,
      suspended: items.filter((m) => m.status === 'suspended').length,
    },
  }
})

export const createPlatformMerchantFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => createMerchantSchema.parse(input))
  .handler(async ({ data }) => {
    await requirePlatformAdmin(getRequestHeaders())
    const { appEnv, db } = getConfiguredDb()

    const existing = await db
      .select({ id: schema.merchants.id })
      .from(schema.merchants)
      .where(eq(schema.merchants.slug, data.slug))
      .limit(1)

    if (existing.length > 0) {
      throw new Error(`Le slug "${data.slug}" est deja utilise.`)
    }

    if (data.phoneNumberId && data.accessToken && !appEnv.APP_ENCRYPTION_KEY) {
      throw new Error("APP_ENCRYPTION_KEY est requis pour chiffrer le token d'acces WhatsApp.")
    }

    const [created] = await db
      .insert(schema.merchants)
      .values({
        slug: data.slug,
        name: data.name,
        description: data.description,
        currency: data.currency,
        language: data.language,
        ownerPhone: data.ownerPhone,
        status: 'onboarding',
        testMode: true,
      })
      .returning()

    if (data.phoneNumberId && data.accessToken) {
      const accessTokenEnc = await encryptSecret(data.accessToken, appEnv.APP_ENCRYPTION_KEY)
      await db.insert(schema.whatsappAccounts).values({
        merchantId: created.id,
        phoneNumberId: data.phoneNumberId,
        accessTokenEnc,
        wabaId: data.wabaId || null,
        displayPhone: data.displayPhone || null,
        status: 'active',
      })
    }

    if (data.seedDefaults) {
      await seedDefaultCatalogAndZones(db, created.id, { catalog: true, zones: true })
    }

    return {
      id: created.id,
      slug: created.slug,
      name: created.name,
    }
  })

export const updatePlatformMerchantStatusFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z
      .object({
        merchantId: z.string().uuid(),
        status: z.enum(['onboarding', 'active', 'suspended']),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    await requirePlatformAdmin(getRequestHeaders())
    const { db } = getConfiguredDb()

    const [updated] = await db
      .update(schema.merchants)
      .set({ status: data.status, updatedAt: new Date() })
      .where(eq(schema.merchants.id, data.merchantId))
      .returning({ id: schema.merchants.id, status: schema.merchants.status })

    if (!updated) {
      throw new Error('Commerce introuvable.')
    }
    return updated
  })

export const deletePlatformMerchantFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => z.object({ merchantId: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    await requirePlatformAdmin(getRequestHeaders())
    const { db } = getConfiguredDb()

    const [deleted] = await db
      .delete(schema.merchants)
      .where(eq(schema.merchants.id, data.merchantId))
      .returning({ id: schema.merchants.id })

    if (!deleted) {
      throw new Error('Commerce introuvable.')
    }
    return { success: true }
  })

export const createMerchantInvitationFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => createInvitationSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requirePlatformAdmin(getRequestHeaders())
    const { appEnv, db } = getConfiguredDb()

    const [merchant] = await db
      .select({ id: schema.merchants.id, slug: schema.merchants.slug })
      .from(schema.merchants)
      .where(eq(schema.merchants.id, data.merchantId))
      .limit(1)

    if (!merchant) {
      throw new Error('Commerce introuvable.')
    }

    const rawToken = generateSecureToken(32)
    const tokenHash = await sha256Hex(rawToken)
    const expiresAt = new Date(Date.now() + data.expiresInHours * 3600_000)

    const [created] = await db
      .insert(schema.invitations)
      .values({
        merchantId: merchant.id,
        email: data.email,
        role: data.role,
        tokenHash,
        expiresAt,
        createdBy: session.user.id,
      })
      .returning({ id: schema.invitations.id, expiresAt: schema.invitations.expiresAt })

    const baseUrl = (appEnv.BETTER_AUTH_URL || 'http://localhost:3000').replace(/\/$/, '')
    return {
      id: created.id,
      inviteUrl: `${baseUrl}/invite/${rawToken}`,
      expiresAt: created.expiresAt.toISOString(),
    }
  })

export const listPlatformInvitationsFn = createServerFn({ method: 'GET' }).handler(async () => {
  await requirePlatformAdmin(getRequestHeaders())
  const { db } = getConfiguredDb()

  const rows = await db
    .select({
      id: schema.invitations.id,
      email: schema.invitations.email,
      role: schema.invitations.role,
      expiresAt: schema.invitations.expiresAt,
      acceptedAt: schema.invitations.acceptedAt,
      createdAt: schema.invitations.createdAt,
      merchantId: schema.merchants.id,
      merchantName: schema.merchants.name,
      merchantSlug: schema.merchants.slug,
    })
    .from(schema.invitations)
    .innerJoin(schema.merchants, eq(schema.invitations.merchantId, schema.merchants.id))
    .orderBy(desc(schema.invitations.createdAt))
    .limit(100)

  const now = Date.now()
  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    role: row.role,
    merchantId: row.merchantId,
    merchantName: row.merchantName,
    merchantSlug: row.merchantSlug,
    expiresAt: row.expiresAt.toISOString(),
    acceptedAt: row.acceptedAt ? row.acceptedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    status: row.acceptedAt
      ? ('accepted' as const)
      : row.expiresAt.getTime() <= now
        ? ('expired' as const)
        : ('pending' as const),
  }))
})

export const revokeInvitationFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => z.object({ invitationId: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    await requirePlatformAdmin(getRequestHeaders())
    const { db } = getConfiguredDb()

    const [deleted] = await db
      .delete(schema.invitations)
      .where(eq(schema.invitations.id, data.invitationId))
      .returning({ id: schema.invitations.id })

    if (!deleted) {
      throw new Error('Invitation introuvable.')
    }
    return { success: true }
  })

export const listPlatformWebhookEventsFn = createServerFn({ method: 'GET' }).handler(async () => {
  await requirePlatformAdmin(getRequestHeaders())
  const { db } = getConfiguredDb()

  const rows = await db
    .select({
      id: schema.webhookEvents.id,
      provider: schema.webhookEvents.provider,
      externalId: schema.webhookEvents.externalId,
      eventType: schema.webhookEvents.eventType,
      signatureValid: schema.webhookEvents.signatureValid,
      status: schema.webhookEvents.status,
      errorMessage: schema.webhookEvents.errorMessage,
      payload: schema.webhookEvents.payload,
      processedAt: schema.webhookEvents.processedAt,
      createdAt: schema.webhookEvents.createdAt,
      merchantSlug: schema.merchants.slug,
      merchantName: schema.merchants.name,
    })
    .from(schema.webhookEvents)
    .leftJoin(schema.merchants, eq(schema.webhookEvents.merchantId, schema.merchants.id))
    .orderBy(desc(schema.webhookEvents.createdAt))
    .limit(100)

  return rows.map((row) => ({
    id: row.id,
    provider: row.provider,
    externalId: row.externalId,
    eventType: row.eventType,
    signatureValid: row.signatureValid,
    status: row.status,
    errorMessage: row.errorMessage,
    payloadJson: JSON.stringify(row.payload, null, 2),
    merchantSlug: row.merchantSlug,
    merchantName: row.merchantName,
    processedAt: row.processedAt ? row.processedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  }))
})
