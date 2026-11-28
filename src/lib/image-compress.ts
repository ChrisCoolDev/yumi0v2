/**
 * Browser-side image compression to square JPEG Base64 thumbnails (< 25 KB),
 * ready for dashboard previews and Meta WhatsApp Flows `start.image`.
 */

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
