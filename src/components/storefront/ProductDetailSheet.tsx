import { Minus, Plus, UtensilsCrossed, X } from 'lucide-react'
import { getPromoPriceDisplay, resolveProductImageSrc } from '@/lib/storefront'
import type { CatalogProduct } from '@/server/bot/catalog'

interface ProductDetailSheetProps {
  product: CatalogProduct
  currency: string
  lang: 'fr' | 'en'
  isOpen: boolean
  quantity: number
  selectedOptions: Record<string, string>
  note: string
  error: string
  unitPrice: number
  formatPrice: (amount: number, currency: string) => string
  onClose: () => void
  onQuantityChange: (nextQty: number) => void
  onSelectOption: (groupId: string, choiceId: string) => void
  onNoteChange: (note: string) => void
  onSubmit: () => void
}

export function ProductDetailSheet({
  product,
  currency,
  lang,
  isOpen,
  quantity,
  selectedOptions,
  note,
  error,
  unitPrice,
  formatPrice,
  onClose,
  onQuantityChange,
  onSelectOption,
  onNoteChange,
  onSubmit,
}: ProductDetailSheetProps) {
  const name = lang === 'en' && product.nameEn?.trim() ? product.nameEn.trim() : product.name
  const imgSrc = resolveProductImageSrc(product)
  const promo = getPromoPriceDisplay(product.price, product.originalPrice)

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
        aria-label={name}
        className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-white text-[#191919] shadow-2xl sm:rounded-3xl"
      >
        {/* Header image + close */}
        <div className="relative h-52 w-full shrink-0 bg-[#F7F7F7]">
          {imgSrc ? (
            <img src={imgSrc} alt={name} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[#9CA3AF]">
              <UtensilsCrossed className="h-12 w-12" />
            </div>
          )}

          {product.promoBadge?.trim() && (
            <span className="absolute top-3.5 left-3.5 rounded-full bg-[#EB1700] px-2.5 py-1 text-[11px] font-bold text-white shadow">
              {product.promoBadge.trim()}
            </span>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'en' ? 'Close' : 'Fermer'}
            className="absolute top-3.5 right-3.5 flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-[#191919] shadow-md transition hover:bg-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
          <div>
            <h2 className="text-[20px] leading-tight font-extrabold text-[#191919]">{name}</h2>
            <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
              <span className="text-[17px] font-extrabold text-[#191919]">
                {formatPrice(unitPrice, currency)}
              </span>
              {promo.hasDiscount && promo.originalPrice !== null && (
                <span className="text-[13px] text-[#606060] line-through">
                  {formatPrice(promo.originalPrice, currency)}
                </span>
              )}
            </div>
            {product.description?.trim() && (
              <p className="mt-2 text-[14px] leading-relaxed text-[#606060]">
                {product.description.trim()}
              </p>
            )}
          </div>

          {/* Option Groups */}
          {(product.options ?? []).map((group) => (
            <div key={group.id} className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[15px] font-bold text-[#191919]">{group.title}</span>
                {group.required ? (
                  <span className="rounded-full bg-[#EB1700]/10 px-2.5 py-0.5 text-[11px] font-bold text-[#EB1700]">
                    {lang === 'en' ? 'Required' : 'Obligatoire'}
                  </span>
                ) : (
                  <span className="text-[11px] font-medium text-[#606060]">
                    {lang === 'en' ? 'Optional' : 'Optionnel'}
                  </span>
                )}
              </div>

              <div className="divide-y divide-[#EBEBEB] overflow-hidden rounded-2xl border border-[#EBEBEB] bg-white">
                {group.choices.map((choice) => {
                  const picked = selectedOptions[group.id] === choice.id
                  return (
                    <label
                      key={choice.id}
                      className={`flex cursor-pointer items-center justify-between gap-3 px-3.5 py-3 transition ${
                        picked ? 'bg-[#FFF5F5]' : 'hover:bg-[#F7F7F7]'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="radio"
                          name={`opt_${group.id}`}
                          checked={picked}
                          onChange={() => onSelectOption(group.id, choice.id)}
                          className="h-4 w-4 accent-[#EB1700]"
                        />
                        <span className="text-[14px] font-medium text-[#191919]">
                          {choice.label}
                        </span>
                      </div>
                      {choice.priceDelta > 0 && (
                        <span className="text-[13px] font-semibold text-[#606060] tabular-nums">
                          +{formatPrice(choice.priceDelta, currency)}
                        </span>
                      )}
                    </label>
                  )
                })}
              </div>
            </div>
          ))}

          {/* Kitchen note */}
          <div className="space-y-1.5">
            <label
              htmlFor="miniapp-note"
              className="block text-[13px] font-semibold text-[#191919]"
            >
              {lang === 'en'
                ? 'Kitchen note (optional, e.g. no pepper)'
                : 'Instructions cuisine (optionnel)'}
            </label>
            <input
              id="miniapp-note"
              type="text"
              maxLength={160}
              value={note}
              onChange={(e) => onNoteChange(e.target.value)}
              placeholder={lang === 'en' ? 'Well done, no onion...' : 'Ex : Sans piment, bien cuit...'}
              className="w-full rounded-xl border border-[#EBEBEB] bg-[#F7F7F7] px-3.5 py-2.5 text-[14px] text-[#191919] placeholder-[#606060] focus:border-[#191919] focus:bg-white focus:outline-none"
            />
          </div>

          {error && (
            <p className="rounded-xl bg-[#FDECEE] px-3.5 py-2.5 text-[13px] font-medium text-[#842029]">
              {error}
            </p>
          )}
        </div>

        {/* Sticky Footer: Quantity stepper + Red CTA */}
        <div className="flex items-center gap-3 border-t border-[#EBEBEB] bg-white p-4">
          <div className="flex items-center gap-2 rounded-full border border-[#EBEBEB] bg-[#F7F7F7] px-2 py-1.5">
            <button
              type="button"
              onClick={() => onQuantityChange(Math.max(1, quantity - 1))}
              aria-label={lang === 'en' ? 'Decrease quantity' : 'Diminuer la quantité'}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#191919] shadow-xs transition hover:bg-[#EBEBEB]"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="w-6 text-center text-[15px] font-bold tabular-nums">{quantity}</span>
            <button
              type="button"
              onClick={() => onQuantityChange(Math.min(50, quantity + 1))}
              aria-label={lang === 'en' ? 'Increase quantity' : 'Augmenter la quantité'}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#191919] shadow-xs transition hover:bg-[#EBEBEB]"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            disabled={!isOpen}
            onClick={onSubmit}
            className="flex-1 rounded-full bg-[#EB1700] px-5 py-3.5 text-[15px] font-bold text-white shadow-sm transition hover:bg-[#D41400] disabled:opacity-45"
          >
            {lang === 'en' ? 'Add to cart' : 'Ajouter'} ·{' '}
            {formatPrice(unitPrice * quantity, currency)}
          </button>
        </div>
      </div>
    </div>
  )
}
