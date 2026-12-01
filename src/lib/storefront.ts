/**
 * Pure DoorDash-inspired Storefront domain helpers & visual registries
 * (Vitest-portable, zero `cloudflare:workers` import).
 */

export const CATEGORY_ICON_KEYS = [
  'burger',
  'chicken',
  'grill',
  'pasta',
  'pizza',
  'sides',
  'drinks',
  'desserts',
  'dish',
] as const

export type CategoryIconKey = (typeof CATEGORY_ICON_KEYS)[number]

export interface CategoryVisualEntry {
  key: CategoryIconKey
  labelFr: string
  labelEn: string
  emoji: string
}

export const CATEGORY_VISUAL_REGISTRY: Record<CategoryIconKey, CategoryVisualEntry> = {
  burger: { key: 'burger', labelFr: 'Burgers', labelEn: 'Burgers', emoji: '🍔' },
  chicken: { key: 'chicken', labelFr: 'Poulet', labelEn: 'Chicken', emoji: '🍗' },
  grill: { key: 'grill', labelFr: 'Grillades', labelEn: 'Grill', emoji: '🍖' },
  pasta: { key: 'pasta', labelFr: 'Pâtes & Riz', labelEn: 'Pasta & Rice', emoji: '🍝' },
  pizza: { key: 'pizza', labelFr: 'Pizzas', labelEn: 'Pizza', emoji: '🍕' },
  sides: { key: 'sides', labelFr: 'Accomp.', labelEn: 'Sides', emoji: '🍟' },
  drinks: { key: 'drinks', labelFr: 'Boissons', labelEn: 'Drinks', emoji: '🥤' },
  desserts: { key: 'desserts', labelFr: 'Desserts', labelEn: 'Desserts', emoji: '🍰' },
  dish: { key: 'dish', labelFr: 'Plats', labelEn: 'Dishes', emoji: '🍽️' },
}

export function isCategoryIconKey(value: string | null | undefined): value is CategoryIconKey {
  return Boolean(value && (CATEGORY_ICON_KEYS as readonly string[]).includes(value))
}

export type ResolvedCategoryVisual =
  | { kind: 'image'; src: string }
  | { kind: 'icon'; iconKey: CategoryIconKey; emoji: string }

/**
 * Resolves Category Visual strictly in priority order:
 * HD R2/HTTPS imageUrl > curated icon key > legacy Base64 thumbnail > default 'dish' icon.
 */
export function resolveCategoryVisual(cat: {
  imageUrl?: string | null
  icon?: string | null
  imageThumbBase64?: string | null
}): ResolvedCategoryVisual {
  const imageUrl = cat.imageUrl?.trim()
  if (imageUrl) {
    return { kind: 'image', src: imageUrl }
  }

  if (isCategoryIconKey(cat.icon)) {
    return {
      kind: 'icon',
      iconKey: cat.icon,
      emoji: CATEGORY_VISUAL_REGISTRY[cat.icon].emoji,
    }
  }

  const thumb = cat.imageThumbBase64?.trim()
  if (thumb) {
    return {
      kind: 'image',
      src: `data:image/jpeg;base64,${thumb}`,
    }
  }

  return {
    kind: 'icon',
    iconKey: 'dish',
    emoji: CATEGORY_VISUAL_REGISTRY.dish.emoji,
  }
}

export function getFeaturedProducts<T extends { isFeatured?: boolean | null }>(products: T[]): T[] {
  return products.filter((p) => Boolean(p.isFeatured))
}

export function resolveProductImageSrc(prod: {
  imageUrl?: string | null
  imageThumbBase64?: string | null
}): string | null {
  const hd = prod.imageUrl?.trim()
  if (hd) return hd
  const thumb = prod.imageThumbBase64?.trim()
  if (thumb) return `data:image/jpeg;base64,${thumb}`
  return null
}

export function getPromoPriceDisplay(
  price: number,
  originalPrice?: number | null,
): {
  hasDiscount: boolean
  originalPrice: number | null
  discountPercent: number | null
} {
  if (
    typeof originalPrice !== 'number' ||
    !Number.isFinite(originalPrice) ||
    originalPrice <= price ||
    originalPrice <= 0
  ) {
    return { hasDiscount: false, originalPrice: null, discountPercent: null }
  }

  const discountPercent = Math.max(1, Math.round(((originalPrice - price) / originalPrice) * 100))
  return {
    hasDiscount: true,
    originalPrice,
    discountPercent,
  }
}

export function canQuickAddProduct<
  T extends { required: boolean; choices: ReadonlyArray<unknown> },
>(product: { options?: ReadonlyArray<T> | null }): boolean {
  const groups = product.options ?? []
  return !groups.some((group) => group.required && group.choices.length > 0)
}

export function formatStoreMoney(amount: number, currency: string): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0
  return `${safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ${currency || 'FCFA'}`
}

export function localizedLabel(
  item: { name: string; nameEn?: string | null },
  lang: 'fr' | 'en',
): string {
  return lang === 'en' && item.nameEn?.trim() ? item.nameEn.trim() : item.name
}
