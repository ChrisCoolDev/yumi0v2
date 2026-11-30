import { z } from 'zod'

export const submitMiniAppCartSchema = z.object({
  slug: z.string().trim().min(1),
  token: z.string().trim().min(10, 'Session WhatsApp requise pour valider dans le chat.'),
  items: z
    .array(
      z.object({
        productNumber: z.coerce.number().int().min(1),
        quantity: z.coerce.number().int().min(1).max(50),
        optionIds: z.array(z.string().trim().min(1).max(64)).max(10).optional().default([]),
        note: z.string().trim().max(160).optional().default(''),
      }),
    )
    .min(1, 'Ajoute au moins un article avant de valider.')
    .max(50),
})

/**
 * Formats a clean WhatsApp pre-filled order message when the Mini-App is opened
 * via a public share link without a signed WhatsApp session token.
 */
export function buildPublicWhatsAppOrderText(params: {
  merchantName: string
  items: Array<{
    productNumber: number
    name: string
    quantity: number
    optionLabels: string[]
    note?: string
  }>
  lang: 'fr' | 'en'
}): string {
  const { merchantName, items, lang } = params
  const header =
    lang === 'en'
      ? `Hello ${merchantName}, I would like to order:`
      : `Bonjour ${merchantName}, je souhaite commander :`
  const lines = items.map((item) => {
    const mods: string[] = []
    if (item.optionLabels.length > 0) mods.push(item.optionLabels.join(', '))
    if (item.note?.trim()) mods.push(`Note: ${item.note.trim()}`)
    const modText = mods.length > 0 ? ` (${mods.join(' · ')})` : ''
    return `- ${item.quantity}x #${item.productNumber} ${item.name}${modText}`
  })
  return [header, ...lines].join('\n')
}
