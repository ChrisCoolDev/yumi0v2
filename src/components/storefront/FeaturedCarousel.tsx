import { UtensilsCrossed } from 'lucide-react'
import { getPromoPriceDisplay, resolveProductImageSrc } from '@/lib/storefront'
import type { CatalogProduct } from '@/server/bot/catalog'
import { QuickAddControl } from './QuickAddControl'

interface FeaturedCarouselProps {
  products: CatalogProduct[]
  currency: string
  lang: 'fr' | 'en'
  isOpen: boolean
  getQuickAddQty: (productNumber: number) => number
  formatPrice: (amount: number, currency: string) => string
  onSelectProduct: (product: CatalogProduct) => void
  onQuickAdd: (product: CatalogProduct) => void
  onQuickDecrement: (product: CatalogProduct) => void
}

export function FeaturedCarousel({
  products,
  currency,
  lang,
  isOpen,
  getQuickAddQty,
  formatPrice,
  onSelectProduct,
  onQuickAdd,
  onQuickDecrement,
}: FeaturedCarouselProps) {
  if (products.length === 0) return null

  return (
    <section aria-label={lang === 'en' ? 'Featured' : 'À la une'} className="pb-5">
      <div className="mb-2.5 flex items-baseline justify-between">
        <h2 className="text-[18px] font-extrabold tracking-tight text-[#191919]">
          {lang === 'en' ? 'Featured & Deals' : 'À la une & Promos'}
        </h2>
      </div>

      <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1">
        {products.map((prod) => {
          const name = lang === 'en' && prod.nameEn?.trim() ? prod.nameEn.trim() : prod.name
          const imgSrc = resolveProductImageSrc(prod)
          const promo = getPromoPriceDisplay(prod.price, prod.originalPrice)
          const badge = prod.promoBadge?.trim()

          return (
            <div
              key={prod.id}
              className="w-[248px] shrink-0 snap-start overflow-hidden rounded-2xl border border-[#EBEBEB] bg-white shadow-xs"
            >
              <div className="relative h-32 w-full bg-[#F7F7F7]">
                <button
                  type="button"
                  onClick={() => onSelectProduct(prod)}
                  className="block h-full w-full text-left"
                >
                  {imgSrc ? (
                    <img src={imgSrc} alt={name} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[#9CA3AF]">
                      <UtensilsCrossed className="h-8 w-8" />
                    </div>
                  )}
                </button>

                {badge && (
                  <span className="absolute top-2.5 left-2.5 rounded-full bg-[#EB1700] px-2.5 py-0.5 text-[11px] font-bold text-white shadow-sm">
                    {badge}
                  </span>
                )}

                <div className="absolute right-2.5 bottom-2.5">
                  <QuickAddControl
                    product={prod}
                    productName={name}
                    quickAddQty={getQuickAddQty(prod.productNumber)}
                    isOpen={isOpen}
                    lang={lang}
                    onQuickAdd={onQuickAdd}
                    onQuickDecrement={onQuickDecrement}
                    onOpenDetail={onSelectProduct}
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSelectProduct(prod)}
                className="block w-full p-3 text-left"
              >
                <p className="truncate text-[14px] font-bold text-[#191919]">{name}</p>
                <div className="mt-1 flex items-baseline gap-2 tabular-nums">
                  <span className="text-[14px] font-extrabold text-[#191919]">
                    {formatPrice(prod.price, currency)}
                  </span>
                  {promo.hasDiscount && promo.originalPrice !== null && (
                    <span className="text-[12px] text-[#606060] line-through">
                      {formatPrice(promo.originalPrice, currency)}
                    </span>
                  )}
                </div>
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}
