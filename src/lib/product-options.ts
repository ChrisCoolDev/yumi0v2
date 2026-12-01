import { z } from 'zod'

export interface ProductOptionChoice {
  id: string
  label: string
  priceDelta: number
}

export interface ProductOptionGroup {
  id: string
  title: string
  required: boolean
  choices: ProductOptionChoice[]
}

export interface SelectedOption {
  groupId: string
  groupTitle: string
  choiceId: string
  choiceLabel: string
  priceDelta: number
}

export const productOptionChoiceSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1, 'Libelle de choix requis.').max(80),
  priceDelta: z.coerce.number().int().min(0, 'Supplement positif ou nul.').default(0),
})

export const productOptionGroupSchema = z.object({
  id: z.string().trim().min(1).max(64),
  title: z.string().trim().min(1, "Titre du groupe d'options requis.").max(80),
  required: z.boolean().default(false),
  choices: z
    .array(productOptionChoiceSchema)
    .min(1, 'Chaque groupe doit contenir au moins un choix.')
    .max(20),
})

export const selectedOptionSchema = z.object({
  groupId: z.string().trim().min(1).max(64),
  groupTitle: z.string().trim().min(1).max(80),
  choiceId: z.string().trim().min(1).max(64),
  choiceLabel: z.string().trim().min(1).max(80),
  priceDelta: z.coerce.number().int().min(0).default(0),
})

/**
 * Normalizes option text for accent/case/whitespace-insensitive matching.
 */
export function normalizeOptionText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}

function findMatchingChoice(
  choices: ProductOptionChoice[],
  normalizedTokens: string[],
  rawTokens: string[],
): ProductOptionChoice | null {
  // 1. Exact ID match
  for (const choice of choices) {
    if (rawTokens.includes(choice.id)) {
      return choice
    }
  }

  // 2. Exact normalized label match
  for (const choice of choices) {
    const normLabel = normalizeOptionText(choice.label)
    if (normLabel && normalizedTokens.includes(normLabel)) {
      return choice
    }
  }

  // 3. Unambiguous substring fallback (token contains choice label or choice label contains token)
  const candidates = new Set<ProductOptionChoice>()
  for (const token of normalizedTokens) {
    if (token.length < 2) continue
    for (const choice of choices) {
      const normLabel = normalizeOptionText(choice.label)
      if (!normLabel) continue
      if (normLabel.includes(token) || token.includes(normLabel)) {
        candidates.add(choice)
      }
    }
  }

  if (candidates.size === 1) {
    return Array.from(candidates)[0] ?? null
  }

  return null
}

/**
 * Resolves requested option IDs/labels against the product's authoritative DB option groups.
 * Enforces single selection per group and copies `priceDelta` strictly from the DB definition.
 */
export function resolveSelectedOptions(
  productOptions: ProductOptionGroup[],
  requested?: string[],
): { selected: SelectedOption[]; priceDeltaTotal: number } {
  if (!Array.isArray(productOptions) || productOptions.length === 0) {
    return { selected: [], priceDeltaTotal: 0 }
  }
  if (!Array.isArray(requested) || requested.length === 0) {
    return { selected: [], priceDeltaTotal: 0 }
  }

  const rawTokens = requested.map((v) => String(v ?? '').trim()).filter(Boolean)
  const normalizedTokens = rawTokens.map((v) => normalizeOptionText(v)).filter(Boolean)
  if (rawTokens.length === 0) {
    return { selected: [], priceDeltaTotal: 0 }
  }

  const selected: SelectedOption[] = []

  for (const group of productOptions) {
    const matched = findMatchingChoice(group.choices ?? [], normalizedTokens, rawTokens)
    if (!matched) continue

    const safeDelta =
      typeof matched.priceDelta === 'number' && Number.isFinite(matched.priceDelta)
        ? Math.max(0, Math.round(matched.priceDelta))
        : 0

    selected.push({
      groupId: group.id,
      groupTitle: group.title,
      choiceId: matched.id,
      choiceLabel: matched.label,
      priceDelta: safeDelta,
    })
  }

  const priceDeltaTotal = selected.reduce((sum, opt) => sum + opt.priceDelta, 0)
  return { selected, priceDeltaTotal }
}

/**
 * Authoritative billing helper: derives unitPrice strictly from `product.price`
 * plus DB option deltas (never from promo display fields such as `originalPrice`).
 */
export function computeAuthoritativeUnitPrice(
  product: { price: number; options?: ProductOptionGroup[] },
  requestedOptions?: string[],
): { unitPrice: number; selected: SelectedOption[]; priceDeltaTotal: number } {
  const { selected, priceDeltaTotal } = resolveSelectedOptions(
    product.options ?? [],
    requestedOptions,
  )
  return {
    unitPrice: Math.max(0, product.price + priceDeltaTotal),
    selected,
    priceDeltaTotal,
  }
}

/**
 * Computes a canonical signature for a cart line from selected options + kitchen note
 * so items with different options or notes stay distinct in `cart_items`.
 */
export function computeItemSignature(
  selectedOptions: SelectedOption[],
  note?: string | null,
): string {
  const optPart = [...selectedOptions]
    .map((o) => `${o.groupId}:${o.choiceId}`)
    .sort()
    .join('|')

  const cleanNote = normalizeOptionText(note ?? '')
  if (!optPart && !cleanNote) return ''
  if (!cleanNote) return optPart
  if (!optPart) return `||note:${cleanNote}`
  return `${optPart}||note:${cleanNote}`
}

/**
 * Formats selected options and kitchen note into a compact display string.
 */
export function formatItemModifiersText(
  selectedOptions?: SelectedOption[] | null,
  note?: string | null,
  lang: 'fr' | 'en' = 'fr',
): string {
  const parts: string[] = []
  if (Array.isArray(selectedOptions) && selectedOptions.length > 0) {
    const optLabels = selectedOptions
      .map((o) => o.choiceLabel.trim())
      .filter(Boolean)
      .join(', ')
    if (optLabels) {
      parts.push(optLabels)
    }
  }
  const cleanNote = note?.trim()
  if (cleanNote) {
    parts.push(`${lang === 'en' ? 'Note' : 'Note'}: ${cleanNote}`)
  }
  return parts.join(' · ')
}
