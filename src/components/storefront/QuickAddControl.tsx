import { Minus, Plus, Trash2 } from 'lucide-react'
import { canQuickAddProduct } from '@/lib/storefront'
import type { CatalogProduct } from '@/server/bot/catalog'

interface QuickAddControlProps {
  product: CatalogProduct
  productName: string
  quickAddQty: number
  isOpen: boolean
  lang: 'fr' | 'en'
  onQuickAdd: (product: CatalogProduct) => void
  onQuickDecrement: (product: CatalogProduct) => void
  onOpenDetail: (product: CatalogProduct) => void
}

export function QuickAddControl({
  product,
  productName,
  quickAddQty,
  isOpen,
  lang,
  onQuickAdd,
  onQuickDecrement,
  onOpenDetail,
}: QuickAddControlProps) {
  const quickEligible = canQuickAddProduct(product)

  if (quickEligible && quickAddQty > 0) {
    return (
      <div
        className="inline-flex h-8 items-center gap-1 rounded-full bg-white px-1 text-[#191919] shadow-md ring-1 ring-black/10"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          disabled={!isOpen}
          onClick={() => onQuickDecrement(product)}
          aria-label={
            quickAddQty === 1
              ? `${lang === 'en' ? 'Remove' : 'Retirer'} ${productName}`
              : `${lang === 'en' ? 'Decrease' : 'Diminuer'} ${productName}`
          }
          className="flex h-6 w-6 items-center justify-center rounded-full text-[#191919] transition hover:bg-[#F7F7F7] disabled:opacity-40"
        >
          {quickAddQty === 1 ? <Trash2 className="h-3.5 w-3.5" /> : <Minus className="h-3.5 w-3.5" />}
        </button>
        <span className="min-w-4 text-center text-[13px] font-bold tabular-nums">
          {quickAddQty}
        </span>
        <button
          type="button"
          disabled={!isOpen || quickAddQty >= 50}
          onClick={() => onQuickAdd(product)}
          aria-label={`${lang === 'en' ? 'Add one more' : 'Ajouter un autre'} ${productName}`}
          className="flex h-6 w-6 items-center justify-center rounded-full text-[#191919] transition hover:bg-[#EB1700] hover:text-white disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
    )
  }

  return (
    <button
      type="button"
      disabled={!isOpen}
      onClick={(e) => {
        e.stopPropagation()
        if (quickEligible) {
          onQuickAdd(product)
        } else {
          onOpenDetail(product)
        }
      }}
      aria-label={`${lang === 'en' ? 'Add' : 'Ajouter'} ${productName}`}
      className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#191919] shadow-md ring-1 ring-black/10 transition hover:bg-[#EB1700] hover:text-white disabled:opacity-40"
    >
      <Plus className="h-4 w-4" />
    </button>
  )
}
