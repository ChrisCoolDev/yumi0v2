/**
 * Setup CLI for registering Meta WhatsApp Flow RSA encryption + Menu Flow v7.0 asset.
 *
 * Usage:
 *   npm run wa:setup-flow -- --slug <merchant-slug> --endpoint https://your-domain/api/webhooks/whatsapp-flow [--generate-key] [--write-env] [--publish] [--dry-run]
 */

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { createDb, schema } from '../src/db'
import { decryptSecret } from '../src/lib/crypto'
import { getMenuFlowJsonDefinition } from '../src/server/providers/whatsapp-flow'

function loadLocalVars(filePath: string): Record<string, string> {
  const out: Record<string, string> = {}
  if (!fs.existsSync(filePath)) return out
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const idx = trimmed.indexOf('=')
    if (idx <= 0) continue
    const key = trimmed.slice(0, idx).trim()
    let val = trimmed.slice(idx + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    out[key] = val
  }
  return out
}

function getArgValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag)
  if (idx >= 0 && idx + 1 < args.length) {
    return args[idx + 1]
  }
  return undefined
}

function deriveSpkiPublicKeyPem(rawPrivateKey: string): string {
  let normalized = rawPrivateKey.trim().replace(/\\n/g, '\n')
  if (!normalized.includes('-----BEGIN')) {
    const decoded = Buffer.from(normalized.replace(/\s+/g, ''), 'base64').toString('utf8')
    if (decoded.includes('-----BEGIN')) {
      normalized = decoded
    }
  }
  const privKey = crypto.createPrivateKey(normalized)
  const pubKey = crypto.createPublicKey(privKey)
  return pubKey.export({ type: 'spki', format: 'pem' }).toString()
}

function upsertDevVar(devVarsPath: string, key: string, value: string): void {
  const existing = fs.existsSync(devVarsPath) ? fs.readFileSync(devVarsPath, 'utf8') : ''
  const lines = existing ? existing.split(/\r?\n/) : []
  let replaced = false
  const updated = lines.map((line) => {
    if (line.startsWith(`${key}=`)) {
      replaced = true
      return `${key}=${value}`
    }
    return line
  })
  if (!replaced) {
    updated.push(`${key}=${value}`)
  }
  fs.writeFileSync(devVarsPath, `${updated.filter((l, idx) => idx < updated.length - 1 || l !== '').join('\n')}\n`)
}

async function metaGraphJson(
  url: string,
  accessToken: string,
  init: RequestInit,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.headers ?? {}),
    },
  })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  return { ok: res.ok, status: res.status, data }
}

async function main() {
  const args = process.argv.slice(2)
  const devVarsPath = path.resolve(process.cwd(), '.dev.vars')
  const fileVars = loadLocalVars(devVarsPath)
  const getVar = (k: string) => process.env[k] || fileVars[k] || ''

  const slug = getArgValue(args, '--slug')
  const endpointArg = getArgValue(args, '--endpoint')
  const flowName = getArgValue(args, '--name') || 'Yumika Menu'
  const shouldGenerateKey = args.includes('--generate-key')
  const shouldWriteEnv = args.includes('--write-env')
  const shouldPublish = args.includes('--publish')
  const dryRun = args.includes('--dry-run')

  let privateKeyRaw = getVar('WHATSAPP_FLOW_PRIVATE_KEY')
  if (shouldGenerateKey || !privateKeyRaw) {
    const { privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    })
    privateKeyRaw = Buffer.from(privateKey, 'utf8').toString('base64')
    console.log('Generated new RSA-2048 PKCS#8 private key (Base64 encoded).')
    if (shouldWriteEnv) {
      upsertDevVar(devVarsPath, 'WHATSAPP_FLOW_PRIVATE_KEY', privateKeyRaw)
      console.log('Saved WHATSAPP_FLOW_PRIVATE_KEY into .dev.vars.')
    } else {
      console.log('Pass --write-env or set WHATSAPP_FLOW_PRIVATE_KEY in your Worker secrets / .dev.vars.')
    }
  }

  const publicKeyPem = deriveSpkiPublicKeyPem(privateKeyRaw)
  const flowJson = getMenuFlowJsonDefinition()

  if (dryRun) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          slug: slug ?? '(not provided)',
          publicKeyPreview: `${publicKeyPem.slice(0, 48)}...`,
          flowVersion: flowJson.version,
          dataApiVersion: flowJson.data_api_version,
          screens: (flowJson.screens as Array<{ id: string }>).map((s) => s.id),
        },
        null,
        2,
      ),
    )
    return
  }

  if (!slug) {
    throw new Error('Missing --slug <merchant-slug>')
  }

  const databaseUrl = getVar('DATABASE_URL')
  const encryptionKey = getVar('APP_ENCRYPTION_KEY')
  const apiVersion = getVar('WHATSAPP_API_VERSION') || 'v22.0'
  const baseUrl = (getVar('BETTER_AUTH_URL') || 'http://localhost:3000').replace(/\/$/, '')
  const endpointUri = endpointArg || `${baseUrl}/api/webhooks/whatsapp-flow`

  if (!databaseUrl || !encryptionKey) {
    throw new Error('DATABASE_URL or APP_ENCRYPTION_KEY is missing.')
  }

  const db = createDb(databaseUrl)
  const [merchant] = await db
    .select()
    .from(schema.merchants)
    .where(eq(schema.merchants.slug, slug))
    .limit(1)

  if (!merchant) {
    throw new Error(`Merchant with slug "${slug}" not found.`)
  }

  const [wa] = await db
    .select()
    .from(schema.whatsappAccounts)
    .where(eq(schema.whatsappAccounts.merchantId, merchant.id))
    .limit(1)

  if (!wa) {
    throw new Error(`No WhatsApp account configured for "${slug}".`)
  }
  if (!wa.wabaId) {
    throw new Error(`Missing wabaId on WhatsApp account for "${slug}". Save it in Settings first.`)
  }

  const accessToken = await decryptSecret(wa.accessTokenEnc, encryptionKey)

  // 1. Register RSA public key for WhatsApp Business Encryption
  console.log(`1/4 Uploading public RSA key to phone_number_id ${wa.phoneNumberId}...`)
  const keyRes = await metaGraphJson(
    `https://graph.facebook.com/${apiVersion}/${wa.phoneNumberId}/whatsapp_business_encryption`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ business_public_key: publicKeyPem }),
    },
  )
  if (!keyRes.ok) {
    throw new Error(`Failed uploading business_public_key (${keyRes.status}): ${JSON.stringify(keyRes.data)}`)
  }
  console.log('Public key registered cleanly.')

  // 2. Create or update Flow on WABA
  let flowId = wa.flowId || ''
  if (!flowId) {
    console.log(`2/4 Creating Flow "${flowName}" on WABA ${wa.wabaId}...`)
    const createRes = await metaGraphJson(
      `https://graph.facebook.com/${apiVersion}/${wa.wabaId}/flows`,
      accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `${flowName} (${merchant.slug})`,
          categories: ['SHOPPING'],
          endpoint_uri: endpointUri,
        }),
      },
    )
    if (!createRes.ok || typeof createRes.data.id !== 'string') {
      throw new Error(`Failed creating Flow (${createRes.status}): ${JSON.stringify(createRes.data)}`)
    }
    flowId = createRes.data.id
    console.log(`Created Flow ID: ${flowId}`)
  } else {
    console.log(`2/4 Updating existing Flow ${flowId} endpoint_uri -> ${endpointUri}...`)
    const updateRes = await metaGraphJson(
      `https://graph.facebook.com/${apiVersion}/${flowId}`,
      accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint_uri: endpointUri }),
      },
    )
    if (!updateRes.ok) {
      throw new Error(`Failed updating Flow endpoint (${updateRes.status}): ${JSON.stringify(updateRes.data)}`)
    }
  }

  // 3. Upload flow.json asset
  console.log(`3/4 Uploading Flow JSON v7.0 asset to Flow ${flowId}...`)
  const form = new FormData()
  form.append('name', 'flow.json')
  form.append('asset_type', 'FLOW_JSON')
  form.append(
    'file',
    new Blob([JSON.stringify(flowJson, null, 2)], { type: 'application/json' }),
    'flow.json',
  )

  const assetRes = await metaGraphJson(
    `https://graph.facebook.com/${apiVersion}/${flowId}/assets`,
    accessToken,
    {
      method: 'POST',
      body: form,
    },
  )
  if (!assetRes.ok) {
    throw new Error(`Failed uploading flow.json (${assetRes.status}): ${JSON.stringify(assetRes.data)}`)
  }
  if (Array.isArray(assetRes.data.validation_errors) && assetRes.data.validation_errors.length > 0) {
    console.warn('Meta Flow validation_errors:', JSON.stringify(assetRes.data.validation_errors, null, 2))
  } else {
    console.log('Flow JSON validated cleanly by Meta.')
  }

  // 4. Persist flowId in Neon & optionally publish
  await db
    .update(schema.whatsappAccounts)
    .set({ flowId, updatedAt: new Date() })
    .where(eq(schema.whatsappAccounts.id, wa.id))

  if (shouldPublish) {
    console.log(`4/4 Publishing Flow ${flowId}...`)
    const pubRes = await metaGraphJson(
      `https://graph.facebook.com/${apiVersion}/${flowId}/publish`,
      accessToken,
      { method: 'POST' },
    )
    if (!pubRes.ok) {
      throw new Error(`Failed publishing Flow (${pubRes.status}): ${JSON.stringify(pubRes.data)}`)
    }
    console.log(`Flow ${flowId} published and saved for "${merchant.name}"!`)
  } else {
    console.log(`4/4 Saved draft Flow ${flowId} for "${merchant.name}". Pass --publish when ready for production.`)
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})
