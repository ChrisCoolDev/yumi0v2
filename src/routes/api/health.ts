import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { sql } from 'drizzle-orm'
import { createDb } from '@/db'
import { parseEnv } from '@/lib/env'
import { logger } from '@/lib/logger'

export const Route = createFileRoute('/api/health')({
  server: {
    handlers: {
      GET: async () => {
        const appEnv = parseEnv(env as unknown as Record<string, unknown>)
        const timestamp = new Date().toISOString()

        if (!appEnv.DATABASE_URL) {
          return Response.json(
            {
              status: 'ok',
              service: 'whatsapp-commerce',
              db: 'not_configured',
              timestamp,
            },
            { status: 200 },
          )
        }

        try {
          const db = createDb(appEnv.DATABASE_URL)
          await db.execute(sql`SELECT 1`)
          return Response.json(
            {
              status: 'ok',
              service: 'whatsapp-commerce',
              db: 'connected',
              timestamp,
            },
            { status: 200 },
          )
        } catch (error) {
          logger.error('Health check database ping failed', { error })
          return Response.json(
            {
              status: 'degraded',
              service: 'whatsapp-commerce',
              db: 'error',
              timestamp,
            },
            { status: 503 },
          )
        }
      },
    },
  },
})
