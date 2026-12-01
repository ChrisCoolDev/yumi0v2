/**
 * Pure Cloudflare R2 tenant-scoped media key validation, upload guards,
 * and Worker proxy helpers (Vitest-portable, zero `cloudflare:workers` import).
 */

export const MEDIA_KINDS = ['cover', 'logo', 'categories', 'products'] as const
export type MediaKind = (typeof MEDIA_KINDS)[number]

export const MAX_MEDIA_BYTES = 2 * 1024 * 1024
export const MAX_MULTIPART_UPLOAD_BYTES = MAX_MEDIA_BYTES + 256 * 1024
export const MEDIA_CACHE_CONTROL = 'public, max-age=31536000, immutable'

export const ALLOWED_MEDIA_MIME_TYPES = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
} as const

export type AllowedMediaMimeType = keyof typeof ALLOWED_MEDIA_MIME_TYPES

const MEDIA_EXT_TO_MIME: Record<string, AllowedMediaMimeType> = {
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
}

export type EffectiveUploadRole = 'super_admin' | 'owner' | 'manager'

export interface MediaBucketObject {
  body?: ReadableStream | ArrayBuffer | Uint8Array | string | null
  httpMetadata?: { contentType?: string }
  httpEtag?: string
}

export interface MediaBucketLike {
  get(key: string): Promise<MediaBucketObject | null>
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | ReadableStream | string,
    options?: { httpMetadata?: { contentType?: string; cacheControl?: string } },
  ): Promise<unknown>
}

const UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const UUID_LOWER_REGEX = new RegExp(`^${UUID_PATTERN}$`)
const MEDIA_KEY_REGEX = new RegExp(
  `^merchants\\/${UUID_PATTERN}\\/(${MEDIA_KINDS.join('|')})\\/${UUID_PATTERN}\\.(${Object.keys(MEDIA_EXT_TO_MIME).join('|')})$`,
)

export function isMediaKind(value: string): value is MediaKind {
  return (MEDIA_KINDS as readonly string[]).includes(value)
}

export function isValidMediaKey(key: string): boolean {
  return MEDIA_KEY_REGEX.test(key)
}

export function isTenantOwnedMediaUrl(url: string, merchantId: string): boolean {
  const trimmed = url.trim()
  if (!trimmed) return true
  if (trimmed.startsWith('/api/media/')) {
    const key = trimmed.slice('/api/media/'.length)
    return isValidMediaKey(key) && key.startsWith(`merchants/${merchantId}/`)
  }
  try {
    return new URL(trimmed).protocol === 'https:'
  } catch {
    return false
  }
}

export function assertTenantOwnedMediaUrl(
  url: string | null | undefined,
  merchantId: string,
): void {
  if (!url) return
  if (!isTenantOwnedMediaUrl(url, merchantId)) {
    throw new Error('URL média non autorisée pour ce commerce.')
  }
}

export function canUploadMediaKind(effectiveRole: EffectiveUploadRole, kind: MediaKind): boolean {
  if (kind === 'cover' || kind === 'logo') {
    return effectiveRole === 'owner' || effectiveRole === 'super_admin'
  }
  return true
}

function validateMediaByteLength(
  byteLength: number,
): { ok: true } | { ok: false; status: 400 | 413; error: string } {
  if (!Number.isFinite(byteLength) || byteLength <= 0) {
    return { ok: false, status: 400, error: 'Fichier image vide' }
  }
  if (byteLength > MAX_MEDIA_BYTES) {
    return { ok: false, status: 413, error: 'Image trop volumineuse (maximum 2 Mo)' }
  }
  return { ok: true }
}

export type ValidateMediaUploadResult =
  | {
      ok: true
      kind: MediaKind
      mimeType: AllowedMediaMimeType
      ext: (typeof ALLOWED_MEDIA_MIME_TYPES)[AllowedMediaMimeType]
    }
  | {
      ok: false
      status: 400 | 413 | 415
      error: string
    }

export function validateMediaUpload(params: {
  kind: string
  mimeType: string
  byteLength: number
}): ValidateMediaUploadResult {
  if (!isMediaKind(params.kind)) {
    return { ok: false, status: 400, error: 'Type de média invalide' }
  }

  const normalizedMime = params.mimeType.trim().toLowerCase()
  if (!(normalizedMime in ALLOWED_MEDIA_MIME_TYPES)) {
    return {
      ok: false,
      status: 415,
      error: 'Format d’image non supporté (WebP, JPEG ou PNG uniquement)',
    }
  }

  const sizeCheck = validateMediaByteLength(params.byteLength)
  if (!sizeCheck.ok) {
    return sizeCheck
  }

  const mimeType = normalizedMime as AllowedMediaMimeType
  return {
    ok: true,
    kind: params.kind,
    mimeType,
    ext: ALLOWED_MEDIA_MIME_TYPES[mimeType],
  }
}

export function hasMatchingImageSignature(
  bytes: Uint8Array,
  mimeType: AllowedMediaMimeType,
): boolean {
  if (mimeType === 'image/png') {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    )
  }

  if (mimeType === 'image/jpeg') {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  }

  // RIFF....WEBP
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  )
}

export function buildTenantMediaKey(params: {
  merchantId: string
  kind: MediaKind
  mimeType: AllowedMediaMimeType
  objectId?: string
}): { key: string; url: string } {
  if (!UUID_LOWER_REGEX.test(params.merchantId)) {
    throw new Error('Identifiant commerce invalide pour la clé média.')
  }
  const ext = ALLOWED_MEDIA_MIME_TYPES[params.mimeType]
  const id = params.objectId ?? crypto.randomUUID()
  const key = `merchants/${params.merchantId}/${params.kind}/${id}.${ext}`
  if (!isValidMediaKey(key)) {
    throw new Error('Clé média générée invalide.')
  }
  return {
    key,
    url: `/api/media/${key}`,
  }
}

export function inferContentTypeFromKey(key: string): string {
  const dotIdx = key.lastIndexOf('.')
  const ext = dotIdx >= 0 ? key.slice(dotIdx + 1).toLowerCase() : ''
  return MEDIA_EXT_TO_MIME[ext] ?? 'application/octet-stream'
}

export async function serveMediaFromBucket(
  bucket: Pick<MediaBucketLike, 'get'> | undefined,
  rawKey: string,
): Promise<Response> {
  if (!isValidMediaKey(rawKey)) {
    return Response.json({ error: 'Clé média invalide' }, { status: 400 })
  }

  if (!bucket) {
    return Response.json({ error: 'Stockage média non configuré' }, { status: 503 })
  }

  const object = await bucket.get(rawKey)
  if (object?.body == null) {
    return Response.json({ error: 'Média introuvable' }, { status: 404 })
  }

  const headers = new Headers({
    'Content-Type': object.httpMetadata?.contentType || inferContentTypeFromKey(rawKey),
    'Cache-Control': MEDIA_CACHE_CONTROL,
    'X-Content-Type-Options': 'nosniff',
  })

  if (object.httpEtag) {
    headers.set('ETag', object.httpEtag)
  }

  return new Response(object.body as BodyInit, {
    status: 200,
    headers,
  })
}

export async function handleTenantMediaUpload(params: {
  bucket: Pick<MediaBucketLike, 'put'> | undefined
  merchantId: string
  effectiveRole: EffectiveUploadRole
  formData: FormData
  objectId?: string
}): Promise<Response> {
  const kindRaw = params.formData.get('kind')
  const kind = typeof kindRaw === 'string' ? kindRaw : ''

  if (!isMediaKind(kind)) {
    return Response.json({ error: 'Type de média invalide' }, { status: 400 })
  }

  if (!canUploadMediaKind(params.effectiveRole, kind)) {
    return Response.json(
      { error: 'Seul le propriétaire peut modifier la bannière ou le logo.' },
      { status: 403 },
    )
  }

  const file = params.formData.get('file')
  if (!(file instanceof Blob)) {
    return Response.json({ error: 'Fichier image manquant' }, { status: 400 })
  }

  const validation = validateMediaUpload({
    kind,
    mimeType: file.type,
    byteLength: file.size,
  })
  if (!validation.ok) {
    return Response.json({ error: validation.error }, { status: validation.status })
  }

  if (!params.bucket) {
    return Response.json({ error: 'Stockage média non configuré' }, { status: 503 })
  }

  const buffer = await file.arrayBuffer()
  const actualSizeCheck = validateMediaByteLength(buffer.byteLength)
  if (!actualSizeCheck.ok) {
    return Response.json({ error: actualSizeCheck.error }, { status: actualSizeCheck.status })
  }

  if (!hasMatchingImageSignature(new Uint8Array(buffer), validation.mimeType)) {
    return Response.json(
      { error: "Contenu de l'image invalide ou corrompu" },
      { status: 415 },
    )
  }

  const { key, url } = buildTenantMediaKey({
    merchantId: params.merchantId,
    kind: validation.kind,
    mimeType: validation.mimeType,
    objectId: params.objectId,
  })

  await params.bucket.put(key, buffer, {
    httpMetadata: {
      contentType: validation.mimeType,
      cacheControl: MEDIA_CACHE_CONTROL,
    },
  })

  return Response.json(
    {
      url,
      key,
      contentType: validation.mimeType,
      bytes: buffer.byteLength,
    },
    { status: 200 },
  )
}
