import { existsSync } from 'node:fs'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { eq } from 'drizzle-orm'
import { createDb, schema } from '../src/db'

if (existsSync('.env')) {
  process.loadEnvFile?.('.env')
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL
  const secret = process.env.BETTER_AUTH_SECRET
  const baseURL = process.env.BETTER_AUTH_URL || 'http://localhost:3000'
  const email = process.env.SEED_ADMIN_EMAIL
  const password = process.env.SEED_ADMIN_PASSWORD
  const name = process.env.SEED_ADMIN_NAME || 'Super Admin'

  if (!databaseUrl || !secret) {
    console.error('Missing DATABASE_URL or BETTER_AUTH_SECRET in environment.')
    process.exit(1)
  }

  if (!email || !password) {
    console.error('Missing SEED_ADMIN_EMAIL or SEED_ADMIN_PASSWORD in environment.')
    process.exit(1)
  }

  if (password.length < 8) {
    console.error('SEED_ADMIN_PASSWORD must be at least 8 characters long.')
    process.exit(1)
  }

  const db = createDb(databaseUrl)
  const existing = await db
    .select({ id: schema.user.id, platformRole: schema.user.platformRole })
    .from(schema.user)
    .where(eq(schema.user.email, email))
    .limit(1)

  if (existing.length > 0) {
    if (existing[0].platformRole !== 'super_admin') {
      await db
        .update(schema.user)
        .set({ platformRole: 'super_admin', updatedAt: new Date() })
        .where(eq(schema.user.id, existing[0].id))
      console.log(`Updated existing user ${email} to super_admin.`)
    } else {
      console.log(`Super admin ${email} already exists.`)
    }
    return
  }

  const auth = betterAuth({
    database: drizzleAdapter(db, { provider: 'pg', schema }),
    secret,
    baseURL,
    emailAndPassword: { enabled: true, minPasswordLength: 8 },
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
  })

  const created = await auth.api.signUpEmail({
    body: {
      email,
      name,
      password,
    },
  })

  await db
    .update(schema.user)
    .set({ platformRole: 'super_admin', emailVerified: true, updatedAt: new Date() })
    .where(eq(schema.user.id, created.user.id))

  console.log(`Super admin seeded: ${email} (id: ${created.user.id})`)
}

main().catch((err) => {
  console.error('Seed failed:', err instanceof Error ? err.message : String(err))
  process.exit(1)
})
