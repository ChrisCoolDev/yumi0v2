import { Plus, UtensilsCrossed, X } from 'lucide-react'
import type { CatalogCategory, CatalogProduct } from '@/server/bot/catalog'

interface CategoryPopoverProps {
  category: CatalogCategory
  products: CatalogProduct[]
  currency: string
  lang: 'fr' | 'en'
  isOpen: boolean
  formatPrice: (amount: number, currency: string) => string
  onClose: () => void
  onSelectProduct: (product: CatalogProduct) => void
  onAddProduct: (product: CatalogProduct) => void
}

export function CategoryPopover({
  category,
  products,
  currency,
  lang,
  isOpen,
  formatPrice,
  onClose,
  onSelectProduct,
  onAddProduct,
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
            <div className="grid grid-cols-2 gap-3">
              {products.map((prod) => {
                const name =
                  lang === 'en' && prod.nameEn?.trim() ? prod.nameEn.trim() : prod.name
                const thumbSrc = prod.imageThumbBase64?.trim()
                  ? `data:image/jpeg;base64,${prod.imageThumbBase64.trim()}`
                  : null

                return (
                  <div
                    key={prod.id}
                    className="flex flex-col overflow-hidden rounded-2xl border border-[#EBEBEB] bg-white"
                  >
                    <div className="relative aspect-square w-full bg-[#F7F7F7]">
                      <button
                        type="button"
                        onClick={() => onSelectProduct(prod)}
                        className="block h-full w-full text-left"
                      >
                        {thumbSrc ? (
                          <img
                            src={thumbSrc}
                            alt={name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[#9CA3AF]">
                            <UtensilsCrossed className="h-7 w-7" />
                          </div>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={!isOpen}
                        onClick={() => onAddProduct(prod)}
                        aria-label={`${lang === 'en' ? 'Add' : 'Ajouter'} ${name}`}
                        className="absolute right-2 bottom-2 flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#191919] shadow-md ring-1 ring-black/5 transition hover:bg-[#EB1700] hover:text-white disabled:opacity-40"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectProduct(prod)}
                      className="flex flex-1 flex-col justify-between p-2.5 text-left"
                    >
                      <p className="line-clamp-2 text-[13px] leading-snug font-semibold text-[#191919]">
                        {name}
                      </p>
                      <p className="mt-1 text-[13px] font-bold text-[#191919] tabular-nums">
                        {formatPrice(prod.price, currency)}
                      </p>
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
