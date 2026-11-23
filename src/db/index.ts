import { neon } from '@neondatabase/serverless'
import { drizzle } from 'drizzle-orm/neon-http'
import * as schema from './schema'

/**
 * Create a per-request Drizzle ORM client backed by Neon's HTTP driver.
 * Never cache this at module scope inside Cloudflare Workers isolates.
 */
export function createDb(databaseUrl: string) {
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required to initialize the database client')
  }
  const sql = neon(databaseUrl)
  return drizzle(sql, { schema })
}

export type Database = ReturnType<typeof createDb>
export { schema }
