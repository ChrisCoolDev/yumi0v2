import { hmacSha256Hex, sha256Hex, timingSafeEqualHex } from '@/lib/crypto'
import { logger } from '@/lib/logger'
import { normalizePhone } from '@/lib/phone'

export interface ParsedWhatsAppMessage {
  phoneNumberId: string
  from: string
  pushName: string
  messageId: string
  timestamp: string
  type: 'text' | 'audio' | 'image' | 'location' | 'interactive' | 'unsupported'
  text: string
  audio?: { id: string; mimeType: string }
  image?: { id: string; caption: string; mimeType?: string }
  location?: { latitude: number; longitude: number; name?: string; address?: string }
  buttonReply?: { id: string; title: string }
  listReply?: { id: string; title: string; description?: string }
  flowData?: Record<string, unknown>
}

export interface InteractiveButton {
  id: string
  title: string
}

export interface InteractiveListRow {
  id: string
  title: string
  description?: string
}

export interface InteractiveListSection {
  title?: string
  rows: InteractiveListRow[]
}

export interface ZoneItem {
  id: string
  zoneNumber: number
  quarter: string
  name: string
  price: number
}

export interface WhatsAppCredentials {
  phoneNumberId: string
  accessToken: string
  apiVersion?: string
}

const DEFAULT_API_VERSION = 'v22.0'
const META_MAX_LIST_ROWS = 10
const REQUEST_TIMEOUT_MS = 15_000

/**
 * Verifies Meta's `X-Hub-Signature-256` header (`sha256=<hex>`) in constant time.
 * Fail-closed: returns false if appSecret or signature header is missing/malformed.
 */
export async function verifyMetaWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string,
): Promise<boolean> {
  if (!appSecret || !signatureHeader) return false
  if (!signatureHeader.startsWith('sha256=')) return false

  const receivedHex = signatureHeader.slice('sha256='.length).trim()
  if (!receivedHex) return false

  const expectedHex = await hmacSha256Hex(rawBody, appSecret)
  return timingSafeEqualHex(receivedHex, expectedHex)
}

/**
 * Verifies Meta webhook GET subscription `hub.verify_token` in constant time.
 * Fail-closed: returns false if either token is empty.
 */
export async function verifyWebhookChallengeToken(
  received: string | null,
  expected: string,
): Promise<boolean> {
  if (!received || !expected) return false
  const [leftHash, rightHash] = await Promise.all([sha256Hex(received), sha256Hex(expected)])
  return timingSafeEqualHex(leftHash, rightHash)
}

/**
 * Parses a Meta WhatsApp Cloud API webhook payload into normalized message objects.
 */
export function parseWhatsAppWebhookPayload(body: unknown): ParsedWhatsAppMessage[] {
  const results: ParsedWhatsAppMessage[] = []
  if (!body || typeof body !== 'object') return results

  const root = body as {
    object?: string
    entry?: Array<{
      changes?: Array<{
        field?: string
        value?: {
          metadata?: { phone_number_id?: string }
          contacts?: Array<{ wa_id?: string; profile?: { name?: string } }>
          messages?: Array<Record<string, unknown>>
        }
      }>
    }>
  }

  if (root.object !== 'whatsapp_business_account') return results

  for (const entry of root.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== 'messages') continue

      const value = change.value
      const phoneNumberId = value?.metadata?.phone_number_id
      if (!phoneNumberId) continue

      const contacts = value?.contacts ?? []
      const messages = value?.messages ?? []

      for (const rawMsg of messages) {
        const msgId = typeof rawMsg.id === 'string' ? rawMsg.id : ''
        const rawFrom = typeof rawMsg.from === 'string' ? rawMsg.from : ''
        if (!msgId || !rawFrom) continue

        const contact = contacts.find((c) => c.wa_id === rawFrom)
        const pushName = contact?.profile?.name?.trim() || 'Client'
        const from = normalizePhone(rawFrom) ?? rawFrom
        const timestamp = typeof rawMsg.timestamp === 'string' ? rawMsg.timestamp : ''
        const msgType = typeof rawMsg.type === 'string' ? rawMsg.type : 'unsupported'

        const parsed: ParsedWhatsAppMessage = {
          phoneNumberId,
          from,
          pushName,
          messageId: msgId,
          timestamp,
          type: 'unsupported',
          text: '',
        }

        if (msgType === 'text') {
          const textObj = rawMsg.text as { body?: string } | undefined
          parsed.type = 'text'
          parsed.text = textObj?.body ?? ''
        } else if (msgType === 'audio') {
          const audioObj = rawMsg.audio as { id?: string; mime_type?: string } | undefined
          parsed.type = 'audio'
          if (audioObj?.id) {
            parsed.audio = {
              id: audioObj.id,
              mimeType: audioObj.mime_type || 'audio/ogg',
            }
          }
        } else if (msgType === 'image') {
          const imgObj = rawMsg.image as
            | { id?: string; caption?: string; mime_type?: string }
            | undefined
          parsed.type = 'image'
          parsed.text = imgObj?.caption ?? ''
          if (imgObj?.id) {
            parsed.image = {
              id: imgObj.id,
              caption: imgObj.caption ?? '',
              mimeType: imgObj.mime_type,
            }
          }
        } else if (msgType === 'location') {
          const locObj = rawMsg.location as
            | { latitude?: unknown; longitude?: unknown; name?: string; address?: string }
            | undefined
          const lat = typeof locObj?.latitude === 'number' ? locObj.latitude : Number(locObj?.latitude)
          const lng =
            typeof locObj?.longitude === 'number' ? locObj.longitude : Number(locObj?.longitude)
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            parsed.type = 'location'
            parsed.location = {
              latitude: lat,
              longitude: lng,
              ...(typeof locObj?.name === 'string' && locObj.name.trim()
                ? { name: locObj.name.trim() }
                : {}),
              ...(typeof locObj?.address === 'string' && locObj.address.trim()
                ? { address: locObj.address.trim() }
                : {}),
            }
            parsed.text =
              [parsed.location.name, parsed.location.address].filter(Boolean).join(' — ') ||
              `GPS (${lat.toFixed(5)}, ${lng.toFixed(5)})`
          }
        } else if (msgType === 'interactive') {
          parsed.type = 'interactive'
          const interactive = rawMsg.interactive as
            | {
                type?: string
                button_reply?: { id?: string; title?: string }
                list_reply?: { id?: string; title?: string; description?: string }
                nfm_reply?: { response_json?: string }
              }
            | undefined

          if (interactive?.type === 'button_reply' && interactive.button_reply?.id) {
            parsed.buttonReply = {
              id: interactive.button_reply.id,
              title: interactive.button_reply.title ?? '',
            }
            parsed.text = interactive.button_reply.id
          } else if (interactive?.type === 'list_reply' && interactive.list_reply?.id) {
            parsed.listReply = {
              id: interactive.list_reply.id,
              title: interactive.list_reply.title ?? '',
              description: interactive.list_reply.description,
            }
            parsed.text = interactive.list_reply.id
          } else if (interactive?.type === 'nfm_reply' && interactive.nfm_reply?.response_json) {
            try {
              parsed.flowData = JSON.parse(interactive.nfm_reply.response_json) as Record<
                string,
                unknown
              >
            } catch {
              parsed.flowData = {}
            }
          }
        }

        results.push(parsed)
      }
    }
  }

  return results
}

/**
 * Formats delivery zones into a Meta interactive list strictly respecting the 10-row ceiling
 * across all sections, adding automatic pagination rows when > 10 zones exist.
 */
export function buildPaginatedZoneList(
  zones: ZoneItem[],
  requestedPage: number,
  lang: 'fr' | 'en',
  currency = 'FCFA',
): {
  body: string
  buttonText: string
  sections: InteractiveListSection[]
  page: number
  totalPages: number
} {
  if (zones.length <= META_MAX_LIST_ROWS) {
    const sections = groupZonesByQuarter(zones, currency)
    return {
      body:
        lang === 'en'
          ? 'Select your delivery zone/sector:'
          : 'Selectionne ton secteur de livraison :',
      buttonText: lang === 'en' ? 'Zones' : 'Quartiers',
      sections,
      page: 0,
      totalPages: 1,
    }
  }

  // Compute pagination slices keeping (items + nav rows <= 10) per page
  const pages: Array<{ start: number; end: number; hasPrev: boolean; hasNext: boolean }> = []
  let cursor = 0
  while (cursor < zones.length) {
    const hasPrev = pages.length > 0
    const remainingAfterCursor = zones.length - cursor
    // Try fitting without a Next button if remaining fits in (10 - (hasPrev ? 1 : 0))
    const maxWithoutNext = META_MAX_LIST_ROWS - (hasPrev ? 1 : 0)
    if (remainingAfterCursor <= maxWithoutNext) {
      pages.push({ start: cursor, end: zones.length, hasPrev, hasNext: false })
      break
    }
    const pageCapacity = META_MAX_LIST_ROWS - (hasPrev ? 1 : 0) - 1
    pages.push({ start: cursor, end: cursor + pageCapacity, hasPrev, hasNext: true })
    cursor += pageCapacity
  }

  const totalPages = pages.length
  const safePage = Math.max(0, Math.min(requestedPage, totalPages - 1))
  const sliceMeta = pages[safePage]
  const pageZones = zones.slice(sliceMeta.start, sliceMeta.end)
  const sections = groupZonesByQuarter(pageZones, currency)

  const navRows: InteractiveListRow[] = []
  if (sliceMeta.hasPrev) {
    navRows.push({
      id: `zone_page_${safePage - 1}`,
      title: lang === 'en' ? 'Previous zones' : 'Quartiers precedents',
      description: lang === 'en' ? `Page ${safePage}/${totalPages}` : `Page ${safePage}/${totalPages}`,
    })
  }
  if (sliceMeta.hasNext) {
    navRows.push({
      id: `zone_page_${safePage + 1}`,
      title: lang === 'en' ? 'More zones...' : 'Autres quartiers...',
      description:
        lang === 'en'
          ? `Page ${safePage + 2}/${totalPages}`
          : `Page ${safePage + 2}/${totalPages}`,
    })
  }

  if (navRows.length > 0) {
    sections.push({
      title: lang === 'en' ? 'Navigation' : 'Navigation',
      rows: navRows,
    })
  }

  return {
    body:
      lang === 'en'
        ? `Select your delivery zone/sector (page ${safePage + 1}/${totalPages}):`
        : `Selectionne ton secteur de livraison (page ${safePage + 1}/${totalPages}) :`,
    buttonText: lang === 'en' ? 'Zones' : 'Quartiers',
    sections: sections.slice(0, 10),
    page: safePage,
    totalPages,
  }
}

function groupZonesByQuarter(zones: ZoneItem[], currency: string): InteractiveListSection[] {
  const groups = new Map<string, InteractiveListRow[]>()
  for (const zone of zones) {
    const quarter = (zone.quarter || 'General').slice(0, 24)
    const rows = groups.get(quarter) ?? []
    rows.push({
      id: `zone_${zone.zoneNumber}`,
      title: zone.name.slice(0, 24),
      description: `${zone.price.toLocaleString('fr-FR')} ${currency}`.slice(0, 72),
    })
    groups.set(quarter, rows)
  }

  return Array.from(groups.entries()).map(([title, rows]) => ({ title, rows }))
}

export function buildCategoryMenuList(params: {
  categories: Array<{ id: string; name: string; nameEn: string | null }>
  products: Array<{ categoryId: string }>
  merchantName: string
  lang: 'fr' | 'en'
  brandName?: string
}): {
  body: string
  buttonText: string
  footer: string
  sections: InteractiveListSection[]
} {
  const { categories, products, merchantName, lang, brandName = 'Yumika' } = params
  const countByCat = new Map<string, number>()
  for (const p of products) {
    countByCat.set(p.categoryId, (countByCat.get(p.categoryId) ?? 0) + 1)
  }

  const nonEmpty = categories.filter((c) => (countByCat.get(c.id) ?? 0) > 0)
  const rows: InteractiveListRow[] = []

  if (nonEmpty.length <= META_MAX_LIST_ROWS) {
    for (const c of nonEmpty) {
      const title = lang === 'en' && c.nameEn?.trim() ? c.nameEn.trim() : c.name
      const count = countByCat.get(c.id) ?? 0
      rows.push({
        id: `cat_${c.id}`,
        title: title.slice(0, 24),
        description:
          lang === 'en' ? `${count} item(s)` : `${count} article${count > 1 ? 's' : ''}`,
      })
    }
  } else {
    for (const c of nonEmpty.slice(0, META_MAX_LIST_ROWS - 1)) {
      const title = lang === 'en' && c.nameEn?.trim() ? c.nameEn.trim() : c.name
      const count = countByCat.get(c.id) ?? 0
      rows.push({
        id: `cat_${c.id}`,
        title: title.slice(0, 24),
        description:
          lang === 'en' ? `${count} item(s)` : `${count} article${count > 1 ? 's' : ''}`,
      })
    }
    rows.push({
      id: 'cat_all',
      title: lang === 'en' ? 'Full menu' : 'Tout le menu',
      description:
        lang === 'en'
          ? `View all ${products.length} items`
          : `Voir les ${products.length} articles`,
    })
  }

  return {
    body:
      lang === 'en'
        ? `Here is the *${merchantName}* menu! Pick a category, or type/voice-note your order directly.`
        : `Voici le menu de *${merchantName}* ! Choisis une catégorie, ou écris/dicte directement ta commande.`,
    buttonText: lang === 'en' ? 'View menu' : 'Voir le menu',
    footer: `powered by ${brandName}`.slice(0, 60),
    sections: [
      {
        title: lang === 'en' ? 'Categories' : 'Catégories',
        rows,
      },
    ],
  }
}

// ─── Meta Cloud API HTTP Helpers ──────────────────────────────────────────────

async function sendMetaRequest(
  creds: WhatsAppCredentials,
  body: Record<string, unknown>,
): Promise<unknown> {
  const version = creds.apiVersion || DEFAULT_API_VERSION
  const url = `https://graph.facebook.com/${version}/${creds.phoneNumberId}/messages`
  const maxAttempts = 3

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${creds.accessToken}`,
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          ...body,
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })

      if (response.ok) {
        return response.json()
      }

      const errPayload = await response.json().catch(() => ({}))
      const errMessage =
        (errPayload as { error?: { message?: string } })?.error?.message ??
        `Meta HTTP ${response.status}`

      if ((response.status === 429 || response.status >= 500) && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 300 * attempt))
        continue
      }

      logger.error('Meta WhatsApp API error', {
        phoneNumberId: creds.phoneNumberId,
        status: response.status,
        errorMessage: errMessage,
      })
      throw new Error(errMessage)
    } catch (error) {
      if (attempt >= maxAttempts) {
        throw error
      }
      await new Promise((r) => setTimeout(r, 300 * attempt))
    }
  }
  return null
}

export async function sendTextMessage(
  creds: WhatsAppCredentials,
  to: string,
  text: string,
): Promise<void> {
  if (!text.trim()) return
  await sendMetaRequest(creds, {
    to,
    type: 'text',
    text: { body: text },
  })
}

export async function sendTextMessages(
  creds: WhatsAppCredentials,
  to: string,
  messages: string[],
): Promise<void> {
  for (const msg of messages) {
    if (msg && msg.trim()) {
      await sendTextMessage(creds, to, msg)
      await new Promise((r) => setTimeout(r, 300))
    }
  }
}

export async function sendButtonMessage(
  creds: WhatsAppCredentials,
  to: string,
  bodyText: string,
  buttons: InteractiveButton[],
  footer?: string,
): Promise<void> {
  const cleanFooter = footer?.trim()
  await sendMetaRequest(creds, {
    to,
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: bodyText },
      ...(cleanFooter ? { footer: { text: cleanFooter.slice(0, 60) } } : {}),
      action: {
        buttons: buttons.slice(0, 3).map((btn, index) => ({
          type: 'reply',
          reply: {
            id: btn.id || `btn_${index}`,
            title: btn.title.slice(0, 20),
          },
        })),
      },
    },
  })
}

export async function sendListMessage(
  creds: WhatsAppCredentials,
  to: string,
  bodyText: string,
  buttonText: string,
  sections: InteractiveListSection[],
  footer?: string,
): Promise<void> {
  // Enforce Meta strict limits: max 10 sections and max 10 total rows across all sections
  let remainingRows = META_MAX_LIST_ROWS
  const boundedSections: InteractiveListSection[] = []

  for (const section of sections.slice(0, 10)) {
    if (remainingRows <= 0) break
    const slicedRows = section.rows.slice(0, remainingRows).map((row) => ({
      id: row.id,
      title: row.title.slice(0, 24),
      description: row.description ? row.description.slice(0, 72) : undefined,
    }))
    if (slicedRows.length > 0) {
      boundedSections.push({
        title: section.title ? section.title.slice(0, 24) : undefined,
        rows: slicedRows,
      })
      remainingRows -= slicedRows.length
    }
  }

  const cleanFooter = footer?.trim()
  await sendMetaRequest(creds, {
    to,
    type: 'interactive',
    interactive: {
      type: 'list',
      body: { text: bodyText },
      ...(cleanFooter ? { footer: { text: cleanFooter.slice(0, 60) } } : {}),
      action: {
        button: buttonText.slice(0, 20),
        sections: boundedSections,
      },
    },
  })
}

export async function sendFlowMessage(
  creds: WhatsAppCredentials,
  to: string,
  params: {
    body: string
    footer?: string
    flowId: string
    flowToken: string
    flowCta: string
    mode?: 'draft' | 'published'
  },
): Promise<void> {
  const cleanFooter = params.footer?.trim()
  await sendMetaRequest(creds, {
    to,
    type: 'interactive',
    interactive: {
      type: 'flow',
      body: { text: params.body },
      ...(cleanFooter ? { footer: { text: cleanFooter.slice(0, 60) } } : {}),
      action: {
        name: 'flow',
        parameters: {
          flow_message_version: '3',
          flow_token: params.flowToken,
          flow_id: params.flowId,
          flow_cta: params.flowCta.slice(0, 20),
          flow_action: 'data_exchange',
          ...(params.mode === 'draft' ? { mode: 'draft' } : {}),
        },
      },
    },
  })
}

export async function sendCtaUrlMessage(
  creds: WhatsAppCredentials,
  to: string,
  params: {
    body: string
    displayText: string
    url: string
    footer?: string
  },
): Promise<void> {
  const cleanFooter = params.footer?.trim()
  await sendMetaRequest(creds, {
    to,
    type: 'interactive',
    interactive: {
      type: 'cta_url',
      body: { text: params.body },
      ...(cleanFooter ? { footer: { text: cleanFooter.slice(0, 60) } } : {}),
      action: {
        name: 'cta_url',
        parameters: {
          display_text: params.displayText.slice(0, 20),
          url: params.url,
        },
      },
    },
  })
}

export async function downloadMedia(
  creds: WhatsAppCredentials,
  mediaId: string,
  maxBytes = 10 * 1024 * 1024,
): Promise<Uint8Array> {
  const version = creds.apiVersion || DEFAULT_API_VERSION
  const metaRes = await fetch(`https://graph.facebook.com/${version}/${mediaId}`, {
    headers: { Authorization: `Bearer ${creds.accessToken}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })

  if (!metaRes.ok) {
    throw new Error(`Failed to get media metadata: HTTP ${metaRes.status}`)
  }

  const meta = (await metaRes.json()) as { url?: string }
  if (!meta.url) {
    throw new Error('Meta media metadata did not contain a download URL')
  }

  const fileRes = await fetch(meta.url, {
    headers: { Authorization: `Bearer ${creds.accessToken}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })

  if (!fileRes.ok) {
    throw new Error(`Failed to download media: HTTP ${fileRes.status}`)
  }

  const contentLengthHeader = fileRes.headers.get('content-length')
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader)
    if (!Number.isNaN(contentLength) && contentLength > maxBytes) {
      throw new Error(`Media exceeds max allowed size (${maxBytes} bytes)`)
    }
  }

  const buffer = await fileRes.arrayBuffer()
  if (buffer.byteLength > maxBytes) {
    throw new Error(`Media exceeds max allowed size (${maxBytes} bytes)`)
  }
  return new Uint8Array(buffer)
}

export async function markAsRead(creds: WhatsAppCredentials, messageId: string): Promise<void> {
  try {
    await sendMetaRequest(creds, {
      status: 'read',
      message_id: messageId,
    })
  } catch (error) {
    logger.warn('Failed to mark WhatsApp message as read', {
      phoneNumberId: creds.phoneNumberId,
      messageId,
      error,
    })
  }
}
