import { eq } from 'drizzle-orm'
import type { Database } from '@/db'
import { schema } from '@/db'
import defaultProducts from '@/db/seeds/default-products.json'
import defaultZones from '@/db/seeds/default-zones.json'

interface SeedCategory {
  name: string
  name_en?: string
  products: Array<{
    id: number
    name: string
    name_en?: string
    price: number
    description?: string
  }>
}

interface SeedZone {
  id: number
  name: string
  price: number
  quarter?: string
}

export async function seedDefaultCatalogAndZones(
  db: Database,
  merchantId: string,
  options: { catalog?: boolean; zones?: boolean } = { catalog: true, zones: true },
) {
  const seedCatalog = options.catalog !== false
  const seedZones = options.zones !== false

  if (seedCatalog) {
    const categories = (defaultProducts as { categories: SeedCategory[] }).categories ?? []
    for (let catIdx = 0; catIdx < categories.length; catIdx++) {
      const cat = categories[catIdx]
      await db
        .insert(schema.productCategories)
        .values({
          merchantId,
          name: cat.name,
          nameEn: cat.name_en || null,
          sortOrder: catIdx + 1,
        })
        .onConflictDoNothing()

      const matchingCats = await db
        .select({ id: schema.productCategories.id, name: schema.productCategories.name })
        .from(schema.productCategories)
        .where(eq(schema.productCategories.merchantId, merchantId))

      const targetCat = matchingCats.find((c) => c.name === cat.name)
      if (!targetCat) continue

      for (let prodIdx = 0; prodIdx < cat.products.length; prodIdx++) {
        const prod = cat.products[prodIdx]
        await db
          .insert(schema.products)
          .values({
            merchantId,
            categoryId: targetCat.id,
            productNumber: prod.id,
            name: prod.name,
            nameEn: prod.name_en || null,
            description: prod.description || null,
            price: prod.price,
            isActive: true,
            sortOrder: prodIdx + 1,
          })
          .onConflictDoNothing()
      }
    }
  }

  if (seedZones) {
    const zones = (defaultZones as SeedZone[]) ?? []
    for (let i = 0; i < zones.length; i++) {
      const zone = zones[i]
      await db
        .insert(schema.deliveryZones)
        .values({
          merchantId,
          quarter: zone.quarter || 'Douala',
          zoneNumber: zone.id || i + 1,
          name: zone.name,
          price: zone.price,
          isActive: true,
          sortOrder: i + 1,
        })
        .onConflictDoNothing()
    }
  }
}
