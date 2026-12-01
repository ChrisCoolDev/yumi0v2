/**
 * Pure Cloudflare R2 tenant-scoped media key validation, upload guards,
 * and Worker proxy helpers (Vitest-portable, zero `cloudflare:workers` import).
 */

export const MEDIA_KINDS = ['cover', 'logo', 'categories', 'products'] as const
export type MediaKind = (typeof MEDIA_KINDS)[number]

export const MAX_MEDIA_BYTES = 2 * 1024 * 1024
export const MEDIA_CACHE_CONTROL = 'public, max-age=31536000, immutable'

export const ALLOWED_MEDIA_MIME_TYPES = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
} as const

export type AllowedMediaMimeType = keyof typeof ALLOWED_MEDIA_MIME_TYPES
export type EffectiveUploadRole = 'super_admin' | 'owner' | 'manager'

export interface MediaBucketObject {
  body: ReadableStream | ArrayBuffer | Uint8Array | string | null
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

const UUID_LOWER_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const MEDIA_KEY_REGEX =
  /^merchants\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(cover|logo|categories|products)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|jpeg|png)$/

export function isMediaKind(value: string): value is MediaKind {
  return (MEDIA_KINDS as readonly string[]).includes(value)
}

export function isValidMediaKey(key: string): boolean {
  return MEDIA_KEY_REGEX.test(key)
}

export function canUploadMediaKind(effectiveRole: EffectiveUploadRole, kind: MediaKind): boolean {
  if (kind === 'cover' || kind === 'logo') {
    return effectiveRole === 'owner' || effectiveRole === 'super_admin'
  }
  return true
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

  if (!Number.isFinite(params.byteLength) || params.byteLength <= 0) {
    return { ok: false, status: 400, error: 'Fichier image vide' }
  }

  if (params.byteLength > MAX_MEDIA_BYTES) {
    return { ok: false, status: 413, error: 'Image trop volumineuse (maximum 2 Mo)' }
  }

  const mimeType = normalizedMime as AllowedMediaMimeType
  return {
    ok: true,
    kind: params.kind,
    mimeType,
    ext: ALLOWED_MEDIA_MIME_TYPES[mimeType],
  }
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
  const lower = key.toLowerCase()
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  return 'application/octet-stream'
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
  if (!object || object.body === null) {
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

  if (!canUploadMediaKind(params.effectiveRole, validation.kind)) {
    return Response.json(
      { error: 'Seul le propriétaire peut modifier la bannière ou le logo.' },
      { status: 403 },
    )
  }

  if (!params.bucket) {
    return Response.json({ error: 'Stockage média non configuré' }, { status: 503 })
  }

  const buffer = await file.arrayBuffer()
  if (buffer.byteLength <= 0) {
    return Response.json({ error: 'Fichier image vide' }, { status: 400 })
  }
  if (buffer.byteLength > MAX_MEDIA_BYTES) {
    return Response.json({ error: 'Image trop volumineuse (maximum 2 Mo)' }, { status: 413 })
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
