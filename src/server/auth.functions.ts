import { createServerFn } from '@tanstack/react-start'
import { getRequestHeaders } from '@tanstack/react-start/server'
import { env } from 'cloudflare:workers'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { createDb, schema } from '@/db'
import { sha256Hex } from '@/lib/crypto'
import { parseEnv } from '@/lib/env'
import { createAuth } from './auth'
import { getSessionWithMemberships } from './auth-guards'
import { validateInvitationRecord } from './rbac'

export const getCurrentSessionFn = createServerFn({ method: 'GET' }).handler(async () => {
  const appEnv = parseEnv(env as unknown as Record<string, unknown>)
  const dbConfigured = Boolean(appEnv.DATABASE_URL && appEnv.BETTER_AUTH_SECRET)

  if (!dbConfigured) {
    return {
      user: null,
      memberships: [],
      dbConfigured: false,
    }
  }

  const headers = getRequestHeaders()
  const session = await getSessionWithMemberships(headers)
  if (!session) {
    return {
      user: null,
      memberships: [],
      dbConfigured: true,
    }
  }

  return {
    user: session.user,
    memberships: session.memberships,
    dbConfigured: true,
  }
})

const invitationTokenSchema = z.object({
  token: z.string().min(10).max(256),
})

export const getInvitationInfoFn = createServerFn({ method: 'GET' })
  .validator((input: unknown) => invitationTokenSchema.parse(input))
  .handler(async ({ data }) => {
    const appEnv = parseEnv(env as unknown as Record<string, unknown>)
    if (!appEnv.DATABASE_URL) {
      return {
        valid: false as const,
        reason: 'not_found' as const,
      }
    }

    const db = createDb(appEnv.DATABASE_URL)
    const tokenHash = await sha256Hex(data.token)

    const [row] = await db
      .select({
        id: schema.invitations.id,
        email: schema.invitations.email,
        role: schema.invitations.role,
        expiresAt: schema.invitations.expiresAt,
        acceptedAt: schema.invitations.acceptedAt,
        merchantName: schema.merchants.name,
        merchantSlug: schema.merchants.slug,
      })
      .from(schema.invitations)
      .innerJoin(schema.merchants, eq(schema.invitations.merchantId, schema.merchants.id))
      .where(eq(schema.invitations.tokenHash, tokenHash))
      .limit(1)

    const check = validateInvitationRecord(row)
    if (!check.valid || !row) {
      return {
        valid: false as const,
        reason: check.valid ? ('not_found' as const) : check.reason,
      }
    }

    return {
      valid: true as const,
      invitation: {
        email: row.email,
        role: row.role,
        merchantName: row.merchantName,
        merchantSlug: row.merchantSlug,
        expiresAt: row.expiresAt.toISOString(),
      },
    }
  })

const acceptInvitationSchema = z.object({
  token: z.string().min(10).max(256),
  name: z.string().trim().min(2).max(100),
  password: z.string().min(8).max(128),
})

export const acceptInvitationFn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => acceptInvitationSchema.parse(input))
  .handler(async ({ data }) => {
    const appEnv = parseEnv(env as unknown as Record<string, unknown>)
    if (!appEnv.DATABASE_URL || !appEnv.BETTER_AUTH_SECRET) {
      throw new Error('Base de donnees ou secret auth non configure.')
    }

    const db = createDb(appEnv.DATABASE_URL)
    const tokenHash = await sha256Hex(data.token)

    const [inv] = await db
      .select({
        id: schema.invitations.id,
        merchantId: schema.invitations.merchantId,
        email: schema.invitations.email,
        role: schema.invitations.role,
        expiresAt: schema.invitations.expiresAt,
        acceptedAt: schema.invitations.acceptedAt,
        merchantSlug: schema.merchants.slug,
      })
      .from(schema.invitations)
      .innerJoin(schema.merchants, eq(schema.invitations.merchantId, schema.merchants.id))
      .where(eq(schema.invitations.tokenHash, tokenHash))
      .limit(1)

    const check = validateInvitationRecord(inv)
    if (!check.valid || !inv) {
      throw new Error(
        check.valid
          ? 'Invitation invalide.'
          : check.reason === 'already_accepted'
            ? 'Cette invitation a deja ete utilisee.'
            : check.reason === 'expired'
              ? 'Cette invitation a expire.'
              : 'Invitation introuvable.',
      )
    }

    const auth = createAuth()
    const headers = getRequestHeaders()

    const signUpResult = await auth.api.signUpEmail({
      body: {
        email: inv.email,
        name: data.name,
        password: data.password,
      },
      headers,
    })

    const userId = signUpResult?.user?.id
    if (!userId) {
      throw new Error('Impossible de creer le compte utilisateur.')
    }

    const [claimed] = await db
      .update(schema.invitations)
      .set({ acceptedAt: new Date() })
      .where(and(eq(schema.invitations.id, inv.id), isNull(schema.invitations.acceptedAt)))
      .returning({ id: schema.invitations.id })

    if (!claimed) {
      throw new Error('Cette invitation a deja ete utilisee.')
    }

    await db
      .insert(schema.merchantMembers)
      .values({
        merchantId: inv.merchantId,
        userId,
        role: inv.role === 'manager' ? 'manager' : 'owner',
      })
      .onConflictDoNothing()

    return {
      success: true,
      merchantSlug: inv.merchantSlug,
    }
  })
