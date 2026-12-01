import { X } from 'lucide-react'
import type { CatalogCategory, CatalogProduct } from '@/server/bot/catalog'
import { ProductCard } from './ProductCard'

interface CategoryPopoverProps {
  category: CatalogCategory
  products: CatalogProduct[]
  currency: string
  lang: 'fr' | 'en'
  isOpen: boolean
  getQuickAddQty: (productNumber: number) => number
  getTotalProductQty: (productNumber: number) => number
  formatPrice: (amount: number, currency: string) => string
  onClose: () => void
  onSelectProduct: (product: CatalogProduct) => void
  onQuickAdd: (product: CatalogProduct) => void
  onQuickDecrement: (product: CatalogProduct) => void
}

export function CategoryPopover({
  category,
  products,
  currency,
  lang,
  isOpen,
  getQuickAddQty,
  getTotalProductQty,
  formatPrice,
  onClose,
  onSelectProduct,
  onQuickAdd,
  onQuickDecrement,
}: CategoryPopoverProps) {
  const catTitle = lang === 'en' && category.nameEn?.trim() ? category.nameEn.trim() : category.name

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={catTitle}
        className="flex max-h-[85vh] w-full max-w-md flex-col rounded-t-3xl bg-white text-[#191919] shadow-2xl sm:rounded-3xl"
      >
        <div className="flex items-center justify-between border-b border-[#EBEBEB] px-4 py-3.5">
          <div className="min-w-0">
            <h2 className="truncate text-[18px] font-extrabold text-[#191919]">{catTitle}</h2>
            <p className="text-[12px] text-[#606060]">
              {products.length}{' '}
              {lang === 'en'
                ? `item${products.length > 1 ? 's' : ''}`
                : `article${products.length > 1 ? 's' : ''}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'en' ? 'Close' : 'Fermer'}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F7F7F7] text-[#191919] transition hover:bg-[#EBEBEB]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {products.length === 0 ? (
            <div className="rounded-2xl bg-[#F7F7F7] p-8 text-center text-[13px] text-[#606060]">
              {lang === 'en'
                ? 'No active dishes in this category.'
                : 'Aucun article actif dans cette catégorie.'}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-x-3 gap-y-5">
              {products.map((prod) => (
                <ProductCard
                  key={prod.id}
                  product={prod}
                  currency={currency}
                  lang={lang}
                  isOpen={isOpen}
                  quickAddQty={getQuickAddQty(prod.productNumber)}
                  totalInCartQty={getTotalProductQty(prod.productNumber)}
                  formatPrice={formatPrice}
                  onOpenDetail={onSelectProduct}
                  onQuickAdd={onQuickAdd}
                  onQuickDecrement={onQuickDecrement}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
