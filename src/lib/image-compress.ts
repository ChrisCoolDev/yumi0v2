/**
 * Browser-side image compression helpers:
 * - Square JPEG Base64 thumbnails (< 25 KB) for Meta WhatsApp Flows `start.image`
 * - HD WebP/JPEG blobs (<= 2 MB) for Cloudflare R2 Storefront media uploads
 */

import { MAX_MEDIA_BYTES, type MediaKind } from './media-storage'

const R2_MAX_EDGE_BY_KIND: Record<MediaKind, number> = {
  cover: 1200,
  products: 800,
  categories: 800,
  logo: 400,
}

function dataUrlToBase64Bytes(dataUrl: string): { base64: string; bytes: number } {
  const commaIdx = dataUrl.indexOf(',')
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0
  const bytes = Math.floor((base64.length * 3) / 4) - padding
  return { base64, bytes }
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error("Impossible de charger l'image."))
    }
    img.src = url
  })
}

export async function compressImageFileToBase64(
  file: File,
  opts?: { size?: number; maxBytes?: number },
): Promise<{ base64: string; bytes: number }> {
  const targetSize = opts?.size ?? 200
  const maxBytes = opts?.maxBytes ?? 24_500
  const img = await loadImageFromFile(file)

  const renderAtSize = (px: number, quality: number) => {
    const canvas = document.createElement('canvas')
    canvas.width = px
    canvas.height = px
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('Contexte Canvas indisponible.')
    }

    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, px, px)

    const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height)
    const sx = Math.max(0, ((img.naturalWidth || img.width) - side) / 2)
    const sy = Math.max(0, ((img.naturalHeight || img.height) - side) / 2)
    ctx.drawImage(img, sx, sy, side, side, 0, 0, px, px)

    return dataUrlToBase64Bytes(canvas.toDataURL('image/jpeg', quality))
  }

  const qualities = [0.82, 0.7, 0.56, 0.42, 0.3]
  for (const quality of qualities) {
    const result = renderAtSize(targetSize, quality)
    if (result.bytes <= maxBytes) {
      return result
    }
  }

  // Fallback to slightly smaller square dimensions if high-detail image still exceeds budget
  for (const fallbackPx of [160, 128]) {
    for (const quality of [0.5, 0.35, 0.25]) {
      const result = renderAtSize(fallbackPx, quality)
      if (result.bytes <= maxBytes) {
        return result
      }
    }
  }

  throw new Error(
    `L'image reste trop lourde après compression (max ${Math.round(maxBytes / 1024)} Ko).`,
  )
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality)
  })
}

export async function compressImageForR2(
  file: File,
  kind: MediaKind,
): Promise<{ blob: Blob; mimeType: 'image/webp' | 'image/jpeg'; bytes: number }> {
  const maxEdge = R2_MAX_EDGE_BY_KIND[kind]
  const img = await loadImageFromFile(file)
  const srcWidth = img.naturalWidth || img.width
  const srcHeight = img.naturalHeight || img.height
  if (srcWidth <= 0 || srcHeight <= 0) {
    throw new Error("Dimensions de l'image invalides.")
  }

  const longest = Math.max(srcWidth, srcHeight)
  const scale = longest > maxEdge ? maxEdge / longest : 1
  const targetWidth = Math.max(1, Math.round(srcWidth * scale))
  const targetHeight = Math.max(1, Math.round(srcHeight * scale))

  const canvas = document.createElement('canvas')
  canvas.width = targetWidth
  canvas.height = targetHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Contexte Canvas indisponible.')
  }

  const drawFrame = (fillWhite: boolean) => {
    ctx.clearRect(0, 0, targetWidth, targetHeight)
    if (fillWhite) {
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, targetWidth, targetHeight)
    }
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight)
  }

  const qualities = [0.84, 0.72, 0.58]

  // Try WebP first to preserve alpha transparency (useful for logos)
  drawFrame(false)
  for (const quality of qualities) {
    const webpBlob = await canvasToBlob(canvas, 'image/webp', quality)
    if (webpBlob && webpBlob.type === 'image/webp' && webpBlob.size > 0) {
      if (webpBlob.size <= MAX_MEDIA_BYTES) {
        return { blob: webpBlob, mimeType: 'image/webp', bytes: webpBlob.size }
      }
      continue
    }
    // Browser does not encode WebP — fall back to JPEG immediately
    break
  }

  drawFrame(true)
  for (const quality of qualities) {
    const jpegBlob = await canvasToBlob(canvas, 'image/jpeg', quality)
    if (jpegBlob && jpegBlob.size > 0 && jpegBlob.size <= MAX_MEDIA_BYTES) {
      return { blob: jpegBlob, mimeType: 'image/jpeg', bytes: jpegBlob.size }
    }
  }

  throw new Error(
    `L'image reste trop lourde après compression (max ${Math.round(MAX_MEDIA_BYTES / (1024 * 1024))} Mo).`,
  )
}

export async function uploadCompressedMediaToR2(
  slug: string,
  file: File,
  kind: MediaKind,
): Promise<{ url: string; bytes: number }> {
  const { blob, mimeType } = await compressImageForR2(file, kind)
  const ext = mimeType === 'image/webp' ? 'webp' : 'jpg'
  const formData = new FormData()
  formData.set('kind', kind)
  formData.set('file', blob, `${kind}.${ext}`)

  const res = await fetch(`/api/store/${encodeURIComponent(slug)}/media`, {
    method: 'POST',
    body: formData,
  })
  const payload = (await res.json().catch(() => ({}))) as {
    url?: string
    bytes?: number
    error?: string
  }
  if (!res.ok || !payload.url) {
    throw new Error(payload.error || "Impossible d'envoyer l'image sur R2.")
  }
  return {
    url: payload.url,
    bytes: payload.bytes ?? blob.size,
  }
}
