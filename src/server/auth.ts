import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { tanstackStartCookies } from 'better-auth/tanstack-start'
import { env } from 'cloudflare:workers'
import { createDb, schema } from '@/db'
import { parseEnv } from '@/lib/env'

/**
 * Creates a per-request Better Auth instance bound to the Worker's runtime env.
 * Never cache this at module scope inside Cloudflare Workers isolates.
 */
export function createAuth(envOverride?: Record<string, unknown>) {
  const appEnv = parseEnv(envOverride ?? (env as unknown as Record<string, unknown>))

  if (!appEnv.DATABASE_URL) {
    throw new Error('DATABASE_URL is required to initialize Better Auth')
  }
  if (!appEnv.BETTER_AUTH_SECRET) {
    throw new Error('BETTER_AUTH_SECRET is required to initialize Better Auth')
  }

  const db = createDb(appEnv.DATABASE_URL)

  return betterAuth({
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema,
    }),
    secret: appEnv.BETTER_AUTH_SECRET,
    baseURL: appEnv.BETTER_AUTH_URL,
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
    },
    user: {
      additionalFields: {
        platformRole: {
          type: 'string',
          required: false,
          defaultValue: 'user',
          input: false,
        },
      },
    },
    session: {
      cookieCache: {
        enabled: true,
        maxAge: 300,
      },
    },
    plugins: [tanstackStartCookies()],
  })
}

export type AppAuth = ReturnType<typeof createAuth>
