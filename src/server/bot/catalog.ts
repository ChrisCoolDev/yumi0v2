import { and, asc, eq } from 'drizzle-orm'
import { schema, type Database } from '@/db'
import type { ProductOptionGroup } from '@/lib/product-options'
import { formatPrice, t, type Lang } from './i18n'

export interface CatalogCategory {
  id: string
  name: string
  nameEn: string | null
  icon?: string | null
  imageUrl?: string | null
  imageThumbBase64?: string | null
  sortOrder: number
}

export interface CatalogProduct {
  id: string
  categoryId: string
  productNumber: number
  name: string
  nameEn: string | null
  description: string | null
  price: number
  originalPrice?: number | null
  isFeatured?: boolean
  promoBadge?: string | null
  imageUrl?: string | null
  imageThumbBase64?: string | null
  options?: ProductOptionGroup[]
  sortOrder: number
}

export interface MerchantCatalog {
  categories: CatalogCategory[]
  products: CatalogProduct[]
}

export async function loadMerchantCatalog(
  db: Database,
  merchantId: string,
): Promise<MerchantCatalog> {
  const [categories, products] = await Promise.all([
    db
      .select({
        id: schema.productCategories.id,
        name: schema.productCategories.name,
        nameEn: schema.productCategories.nameEn,
        icon: schema.productCategories.icon,
        imageUrl: schema.productCategories.imageUrl,
        imageThumbBase64: schema.productCategories.imageThumbBase64,
        sortOrder: schema.productCategories.sortOrder,
      })
      .from(schema.productCategories)
      .where(eq(schema.productCategories.merchantId, merchantId))
      .orderBy(asc(schema.productCategories.sortOrder), asc(schema.productCategories.name)),
    db
      .select({
        id: schema.products.id,
        categoryId: schema.products.categoryId,
        productNumber: schema.products.productNumber,
        name: schema.products.name,
        nameEn: schema.products.nameEn,
        description: schema.products.description,
        price: schema.products.price,
        originalPrice: schema.products.originalPrice,
        isFeatured: schema.products.isFeatured,
        promoBadge: schema.products.promoBadge,
        imageUrl: schema.products.imageUrl,
        imageThumbBase64: schema.products.imageThumbBase64,
        options: schema.products.options,
        sortOrder: schema.products.sortOrder,
      })
      .from(schema.products)
      .where(and(eq(schema.products.merchantId, merchantId), eq(schema.products.isActive, true)))
      .orderBy(asc(schema.products.sortOrder), asc(schema.products.productNumber)),
  ])

  return { categories, products }
}

export async function findActiveProductByNumber(
  db: Database,
  merchantId: string,
  productNumber: number,
): Promise<CatalogProduct | null> {
  const [row] = await db
    .select({
      id: schema.products.id,
      categoryId: schema.products.categoryId,
      productNumber: schema.products.productNumber,
      name: schema.products.name,
      nameEn: schema.products.nameEn,
      description: schema.products.description,
      price: schema.products.price,
      originalPrice: schema.products.originalPrice,
      isFeatured: schema.products.isFeatured,
      promoBadge: schema.products.promoBadge,
      imageUrl: schema.products.imageUrl,
      imageThumbBase64: schema.products.imageThumbBase64,
      options: schema.products.options,
      sortOrder: schema.products.sortOrder,
    })
    .from(schema.products)
    .where(
      and(
        eq(schema.products.merchantId, merchantId),
        eq(schema.products.productNumber, productNumber),
        eq(schema.products.isActive, true),
      ),
    )
    .limit(1)

  return row ?? null
}

function localizedProductName(product: { name: string; nameEn: string | null }, lang: Lang): string {
  return lang === 'en' && product.nameEn?.trim() ? product.nameEn.trim() : product.name
}

export function getLocalizedCatalogText(
  catalog: MerchantCatalog,
  merchantName: string,
  currency: string,
  lang: Lang,
): string {
  if (catalog.products.length === 0) {
    return t(lang, 'menuEmpty', { merchant: merchantName })
  }

  const lines: string[] = [
    lang === 'en' ? `*Menu — ${merchantName}*` : `*Carte — ${merchantName}*`,
    '',
  ]

  const productsByCat = new Map<string, CatalogProduct[]>()
  for (const product of catalog.products) {
    const list = productsByCat.get(product.categoryId) ?? []
    list.push(product)
    productsByCat.set(product.categoryId, list)
  }

  for (const cat of catalog.categories) {
    const items = productsByCat.get(cat.id)
    if (!items || items.length === 0) continue

    const catName = lang === 'en' && cat.nameEn?.trim() ? cat.nameEn.trim() : cat.name
    lines.push(`*${catName}*`)
    for (const p of items) {
      lines.push(`• *#${p.productNumber}* ${localizedProductName(p, lang)} — ${formatPrice(p.price, currency)}`)
    }
    lines.push('')
  }

  lines.push(
    lang === 'en'
      ? '_Reply with the items you want (e.g. "2x #1") or send #cart to review._'
      : '_Indiquez vos choix (ex: "2x #1") ou envoyez #panier pour vérifier._',
  )

  return lines.join('\n').trim()
}

export function getCategoryProductsText(
  catalog: MerchantCatalog,
  categoryId: string,
  currency: string,
  lang: Lang,
): string {
  const category = catalog.categories.find((c) => c.id === categoryId)
  const items = catalog.products.filter((p) => p.categoryId === categoryId)
  if (!category || items.length === 0) {
    return lang === 'en'
      ? 'No active items in this category right now.'
      : 'Aucun article disponible dans cette catégorie pour le moment.'
  }

  const catName = lang === 'en' && category.nameEn?.trim() ? category.nameEn.trim() : category.name
  const lines: string[] = [`*${catName}*`, '']
  for (const p of items) {
    lines.push(
      `• *#${p.productNumber}* ${localizedProductName(p, lang)} — ${formatPrice(p.price, currency)}`,
    )
    if (p.description?.trim()) {
      lines.push(`  _${p.description.trim()}_`)
    }
    const groups = p.options ?? []
    if (groups.length > 0) {
      const titles = groups.map((g) => g.title).join(', ')
      lines.push(`  _${lang === 'en' ? 'Options' : 'Options'} : ${titles}_`)
    }
  }
  lines.push('')
  lines.push(
    lang === 'en'
      ? '_Reply with what you want (e.g. "2x #1") or send #cart to review._'
      : '_Dis-moi ce qui te fait plaisir (ex: "2x #1") ou tape #panier._',
  )
  return lines.join('\n').trim()
}

export function getCompactCatalogForLLM(
  catalog: MerchantCatalog,
  currency: string,
  lang: Lang,
): string {
  if (catalog.products.length === 0) {
    return lang === 'en' ? '(No active products)' : '(Aucun produit actif)'
  }

  const catMap = new Map(
    catalog.categories.map((c) => [
      c.id,
      lang === 'en' && c.nameEn?.trim() ? c.nameEn.trim() : c.name,
    ]),
  )

  return catalog.products
    .map((p) => {
      const catName = catMap.get(p.categoryId) ?? ''
      const desc = p.description ? ` (${p.description})` : ''
      const groups = p.options ?? []
      const optionsText =
        groups.length > 0
          ? ' | Options: ' +
            groups
              .map((g) => {
                const reqLabel = g.required
                  ? lang === 'en'
                    ? 'required'
                    : 'obligatoire'
                  : lang === 'en'
                    ? 'optional'
                    : 'optionnel'
                const choices = g.choices
                  .map((c) => `${c.label} (+${formatPrice(c.priceDelta, currency)})`)
                  .join(', ')
                return `${g.title} (${reqLabel}): ${choices}`
              })
              .join(' ; ')
          : ''
      return `[#${p.productNumber}] ${localizedProductName(p, lang)} (${catName}) — ${formatPrice(p.price, currency)}${desc}${optionsText}`
    })
    .join('\n')
}
