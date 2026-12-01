import { UtensilsCrossed } from 'lucide-react'
import { getPromoPriceDisplay, resolveProductImageSrc } from '@/lib/storefront'
import type { CatalogProduct } from '@/server/bot/catalog'
import { QuickAddControl } from './QuickAddControl'

interface ProductCardProps {
  product: CatalogProduct
  currency: string
  lang: 'fr' | 'en'
  isOpen: boolean
  quickAddQty: number
  totalInCartQty: number
  formatPrice: (amount: number, currency: string) => string
  onOpenDetail: (product: CatalogProduct) => void
  onQuickAdd: (product: CatalogProduct) => void
  onQuickDecrement: (product: CatalogProduct) => void
}

export function ProductCard({
  product,
  currency,
  lang,
  isOpen,
  quickAddQty,
  totalInCartQty,
  formatPrice,
  onOpenDetail,
  onQuickAdd,
  onQuickDecrement,
}: ProductCardProps) {
  const name = lang === 'en' && product.nameEn?.trim() ? product.nameEn.trim() : product.name
  const imgSrc = resolveProductImageSrc(product)
  const promo = getPromoPriceDisplay(product.price, product.originalPrice)
  const badge = product.promoBadge?.trim()
  const hasOpts = (product.options?.length ?? 0) > 0

  return (
    <article className="flex flex-col">
      <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-[#EBEBEB] bg-[#F7F7F7]">
        <button
          type="button"
          onClick={() => onOpenDetail(product)}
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
          <span className="absolute top-2 left-2 rounded-full bg-[#EB1700] px-2 py-0.5 text-[10px] font-bold text-white shadow-sm">
            {badge}
          </span>
        )}

        {totalInCartQty > 0 && quickAddQty === 0 && (
          <span className="absolute top-2 right-2 rounded-full bg-[#191919] px-2 py-0.5 text-[10px] font-bold text-white shadow-sm">
            ×{totalInCartQty}
          </span>
        )}

        <div className="absolute right-2 bottom-2">
          <QuickAddControl
            product={product}
            productName={name}
            quickAddQty={quickAddQty}
            isOpen={isOpen}
            lang={lang}
            onQuickAdd={onQuickAdd}
            onQuickDecrement={onQuickDecrement}
            onOpenDetail={onOpenDetail}
          />
        </div>
      </div>

      <button
        type="button"
        onClick={() => onOpenDetail(product)}
        className="mt-2 flex flex-1 flex-col text-left"
      >
        <h3 className="line-clamp-2 text-[14px] leading-snug font-semibold text-[#191919]">
          {name}
        </h3>
        <div className="mt-1 flex flex-wrap items-baseline gap-1.5 tabular-nums">
          <span className="text-[14px] font-bold text-[#191919]">
            {formatPrice(product.price, currency)}
          </span>
          {promo.hasDiscount && promo.originalPrice !== null && (
            <span className="text-[12px] text-[#606060] line-through">
              {formatPrice(promo.originalPrice, currency)}
            </span>
          )}
        </div>
        {hasOpts && (
          <span className="mt-0.5 text-[11px] font-medium text-[#606060]">
            {lang === 'en' ? 'Options available' : 'Options au choix'}
          </span>
        )}
      </button>
    </article>
  )
}
