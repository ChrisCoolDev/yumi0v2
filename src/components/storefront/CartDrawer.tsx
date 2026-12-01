import { Minus, Plus, Trash2, UtensilsCrossed, X } from 'lucide-react'
import { formatItemModifiersText, type SelectedOption } from '@/lib/product-options'
import { resolveProductImageSrc } from '@/lib/storefront'
import type { CatalogProduct } from '@/server/bot/catalog'

export interface CartDrawerLine {
  key: string
  productNumber: number
  name: string
  nameEn: string | null
  unitPrice: number
  quantity: number
  selectedOptions: SelectedOption[]
  note: string
}

interface CartDrawerProps {
  lines: CartDrawerLine[]
  productByNum: Map<number, CatalogProduct>
  currency: string
  lang: 'fr' | 'en'
  isOpen: boolean
  authenticated: boolean
  submitting: boolean
  subtotal: number
  formatPrice: (amount: number, currency: string) => string
  onClose: () => void
  onUpdateQty: (key: string, delta: number) => void
  onRemoveLine: (key: string) => void
  onSubmit: () => void
}

export function CartDrawer({
  lines,
  productByNum,
  currency,
  lang,
  isOpen,
  authenticated,
  submitting,
  subtotal,
  formatPrice,
  onClose,
  onUpdateQty,
  onRemoveLine,
  onSubmit,
}: CartDrawerProps) {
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
        aria-label={lang === 'en' ? 'My cart' : 'Mon panier'}
        className="flex max-h-[90vh] w-full max-w-md flex-col rounded-t-3xl bg-white text-[#191919] shadow-2xl sm:rounded-3xl"
      >
        <div className="flex items-center justify-between border-b border-[#EBEBEB] px-4 py-3.5">
          <h2 className="text-[18px] font-extrabold text-[#191919]">
            {lang === 'en' ? 'My order' : 'Ma commande'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'en' ? 'Close' : 'Fermer'}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F7F7F7] text-[#191919] transition hover:bg-[#EBEBEB]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 divide-y divide-[#EBEBEB] overflow-y-auto px-4 py-2">
          {lines.length === 0 ? (
            <p className="py-10 text-center text-[14px] text-[#606060]">
              {lang === 'en' ? 'Your cart is empty.' : 'Votre panier est vide.'}
            </p>
          ) : (
            lines.map((line) => {
              const prod = productByNum.get(line.productNumber)
              const rawName = prod ?? line
              const name =
                lang === 'en' && rawName.nameEn?.trim()
                  ? rawName.nameEn.trim()
                  : rawName.name
              const mods = formatItemModifiersText(line.selectedOptions, line.note, lang)
              const imgSrc = prod ? resolveProductImageSrc(prod) : null

              return (
                <div key={line.key} className="flex items-start justify-between gap-3 py-3.5">
                  <div className="flex min-w-0 items-start gap-3">
                    {imgSrc ? (
                      <img
                        src={imgSrc}
                        alt={name}
                        className="h-12 w-12 shrink-0 rounded-xl border border-[#EBEBEB] object-cover"
                      />
                    ) : (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#EBEBEB] bg-[#F7F7F7] text-[#9CA3AF]">
                        <UtensilsCrossed className="h-4 w-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-[14px] font-bold text-[#191919]">{name}</p>
                      {mods && <p className="mt-0.5 text-[12px] text-[#606060]">{mods}</p>}
                      <p className="mt-1 text-[13px] font-bold text-[#191919] tabular-nums">
                        {formatPrice(line.unitPrice * line.quantity, currency)}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <div className="flex items-center gap-1 rounded-full border border-[#EBEBEB] bg-[#F7F7F7] px-1 py-0.5">
                      <button
                        type="button"
                        onClick={() => onUpdateQty(line.key, -1)}
                        aria-label={lang === 'en' ? 'Decrease quantity' : 'Diminuer la quantité'}
                        className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-[#191919] shadow-xs transition hover:bg-[#EBEBEB]"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="min-w-5 text-center text-[13px] font-bold tabular-nums">
                        {line.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateQty(line.key, 1)}
                        aria-label={lang === 'en' ? 'Increase quantity' : 'Augmenter la quantité'}
                        className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-[#191919] shadow-xs transition hover:bg-[#EB1700] hover:text-white"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveLine(line.key)}
                      className="rounded-full p-1.5 text-[#606060] transition hover:bg-[#FDECEE] hover:text-[#EB1700]"
                      aria-label={lang === 'en' ? 'Remove item' : 'Retirer'}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>

        {lines.length > 0 && (
          <div className="space-y-3 border-t border-[#EBEBEB] bg-white p-4">
            <div className="flex items-center justify-between text-[16px] font-extrabold text-[#191919]">
              <span>{lang === 'en' ? 'Subtotal' : 'Sous-total'}</span>
              <span className="tabular-nums">{formatPrice(subtotal, currency)}</span>
            </div>
            <button
              type="button"
              disabled={submitting || !isOpen}
              onClick={onSubmit}
              className="w-full rounded-full bg-[#EB1700] py-3.5 text-[15px] font-bold text-white shadow-sm transition hover:bg-[#D41400] disabled:opacity-45"
            >
              {submitting
                ? lang === 'en'
                  ? 'Sending to WhatsApp...'
                  : 'Envoi vers WhatsApp...'
                : authenticated
                  ? lang === 'en'
                    ? 'Save & continue in WhatsApp'
                    : 'Enregistrer ma commande'
                  : lang === 'en'
                    ? 'Order via WhatsApp'
                    : 'Commander sur WhatsApp'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
