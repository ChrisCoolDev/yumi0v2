import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { createDb, schema } from '@/db'
import { parseEnv } from '@/lib/env'
import { createAuth } from './auth'
import {
  canAccessMerchant,
  canAccessPlatform,
  type MerchantMembership,
  type MerchantRole,
  type PlatformRole,
} from './rbac'

export * from './rbac'

export interface AuthUser {
  id: string
  name: string
  email: string
  platformRole: PlatformRole
}

export interface SessionContext {
  user: AuthUser
  memberships: MerchantMembership[]
  dbConfigured: boolean
}

export async function getSessionWithMemberships(headers: Headers): Promise<SessionContext | null> {
  const appEnv = parseEnv(env as unknown as Record<string, unknown>)
  if (!appEnv.DATABASE_URL || !appEnv.BETTER_AUTH_SECRET) {
    return null
  }

  const auth = createAuth()
  const sessionResult = await auth.api.getSession({ headers })
  if (!sessionResult?.user) {
    return null
  }

  const rawUser = sessionResult.user as {
    id: string
    name: string
    email: string
    platformRole?: string | null
  }

  const platformRole: PlatformRole =
    rawUser.platformRole === 'super_admin' ? 'super_admin' : 'user'

  const db = createDb(appEnv.DATABASE_URL)
  const rows = await db
    .select({
      merchantId: schema.merchants.id,
      slug: schema.merchants.slug,
      name: schema.merchants.name,
      role: schema.merchantMembers.role,
      status: schema.merchants.status,
      testMode: schema.merchants.testMode,
    })
    .from(schema.merchantMembers)
    .innerJoin(schema.merchants, eq(schema.merchantMembers.merchantId, schema.merchants.id))
    .where(eq(schema.merchantMembers.userId, rawUser.id))

  const memberships: MerchantMembership[] = rows.map((row) => ({
    merchantId: row.merchantId,
    slug: row.slug,
    name: row.name,
    role: row.role === 'owner' ? 'owner' : 'manager',
    status: row.status,
    testMode: row.testMode,
  }))

  return {
    user: {
      id: rawUser.id,
      name: rawUser.name,
      email: rawUser.email,
      platformRole,
    },
    memberships,
    dbConfigured: true,
  }
}

export async function requireAuth(headers: Headers): Promise<SessionContext> {
  const session = await getSessionWithMemberships(headers)
  if (!session) {
    throw Response.json({ error: 'Authentification requise' }, { status: 401 })
  }
  return session
}

export async function requirePlatformAdmin(headers: Headers): Promise<SessionContext> {
  const session = await requireAuth(headers)
  if (!canAccessPlatform(session.user.platformRole)) {
    throw Response.json({ error: 'Acces reserve aux administrateurs plateforme' }, { status: 403 })
  }
  return session
}

export async function requireMerchantAccess(
  headers: Headers,
  slug: string,
  allowedRoles?: MerchantRole[],
) {
  const session = await requireAuth(headers)
  const appEnv = parseEnv(env as unknown as Record<string, unknown>)
  const db = createDb(appEnv.DATABASE_URL)

  const [merchant] = await db
    .select()
    .from(schema.merchants)
    .where(eq(schema.merchants.slug, slug))
    .limit(1)

  if (!merchant) {
    throw Response.json({ error: 'Commerce introuvable' }, { status: 404 })
  }

  const check = canAccessMerchant({
    platformRole: session.user.platformRole,
    memberships: session.memberships,
    targetSlug: slug,
    allowedRoles,
  })

  if (!check.allowed || !check.effectiveRole) {
    throw Response.json({ error: 'Acces refuse pour ce commerce' }, { status: 403 })
  }

  return {
    session,
    merchant,
    effectiveRole: check.effectiveRole,
  }
}
