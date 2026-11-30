import { z } from 'zod'

const envSchema = z.object({
  DATABASE_URL: z.string().optional().default(''),
  APP_ENCRYPTION_KEY: z.string().optional().default(''),
  BETTER_AUTH_SECRET: z.string().optional().default(''),
  BETTER_AUTH_URL: z.string().optional().default('http://localhost:3000'),
  META_APP_SECRET: z.string().optional().default(''),
  WHATSAPP_VERIFY_TOKEN: z.string().optional().default(''),
  WHATSAPP_API_VERSION: z.string().optional().default('v22.0'),
  AI_PRIMARY_PROVIDER: z.enum(['workers-ai', 'gemini']).optional().default('workers-ai'),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().optional().default('gemini-flash-lite-latest'),
  CF_AI_GATEWAY_ID: z.string().optional().default(''),
  PLATFORM_BRAND_NAME: z.string().optional().default('Yumika'),
  PUBLIC_APP_URL: z.string().optional().default(''),
  WHATSAPP_MENU_MODE: z.enum(['auto', 'miniapp', 'flow', 'list']).optional().default('auto'),
  WHATSAPP_FLOW_PRIVATE_KEY: z.string().optional().default(''),
  WHATSAPP_FLOW_MODE: z.enum(['draft', 'published']).optional().default('published'),
})

export type AppEnv = z.infer<typeof envSchema>

export function parseEnv(raw: Record<string, unknown>): AppEnv {
  return envSchema.parse(raw)
}
