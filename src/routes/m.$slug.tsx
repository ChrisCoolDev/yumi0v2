import * as React from 'react'
import { createFileRoute } from '@tanstack/react-router'
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Store,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react'
import { useToast } from '@/components/ui'
import { CategoryPopover } from '@/components/storefront/CategoryPopover'
import { FeaturedCarousel } from '@/components/storefront/FeaturedCarousel'
import { buildPublicWhatsAppOrderText } from '@/lib/miniapp-menu'
import { getFeaturedProducts, resolveCategoryVisual } from '@/lib/storefront'
import {
  computeItemSignature,
  formatItemModifiersText,
  resolveSelectedOptions,
  type ProductOptionGroup,
  type SelectedOption,
} from '@/lib/product-options'
import { getPublicMenuFn, submitMiniAppCartFn } from '@/server/menu.functions'

export const Route = createFileRoute('/m/$slug')({
  validateSearch: (search: Record<string, unknown>): { t?: string } => ({
    t: typeof search.t === 'string' && search.t.trim() ? search.t.trim() : undefined,
  }),
  loaderDeps: ({ search }) => ({ t: search.t }),
  loader: async ({ params, deps }) => {
    return await getPublicMenuFn({ data: { slug: params.slug, token: deps.t } })
  },
  component: MiniAppMenuPage,
})

type PublicMenuData = Awaited<ReturnType<typeof getPublicMenuFn>>
type MenuCategory = PublicMenuData['categories'][number]
type MenuProduct = PublicMenuData['products'][number]

interface LocalCartLine {
  key: string
  productNumber: number
  name: string
  nameEn: string | null
  basePrice: number
  unitPrice: number
  quantity: number
  optionIds: string[]
  selectedOptions: SelectedOption[]
  note: string
}

function formatMoney(amount: number, currency: string): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0
  return `${safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ${currency || 'FCFA'}`
}

function MiniAppMenuPage() {
  const data = Route.useLoaderData()
  const search = Route.useSearch()
  const { showToast } = useToast()

  const [lang, setLang] = React.useState<'fr' | 'en'>(data.session.lang)
  const [selectedCatId, setSelectedCatId] = React.useState<string | null>(null)
  const [query, setQuery] = React.useState('')

  const productByNum = React.useMemo(
    () => new Map(data.products.map((p) => [p.productNumber, p])),
    [data.products],
  )

  const [cartLines, setCartLines] = React.useState<LocalCartLine[]>(() => {
    const out: LocalCartLine[] = []
    for (const init of data.session.initialCart) {
      const prod = data.products.find((p) => p.productNumber === init.productNumber)
      if (!prod) continue
      const { selected, priceDeltaTotal } = resolveSelectedOptions(
        prod.options ?? [],
        init.optionIds,
      )
      const sig = computeItemSignature(selected, init.note)
      out.push({
        key: `${prod.productNumber}::${sig}`,
        productNumber: prod.productNumber,
        name: prod.name,
        nameEn: prod.nameEn,
        basePrice: prod.price,
        unitPrice: Math.max(0, prod.price + priceDeltaTotal),
        quantity: init.quantity,
        optionIds: selected.map((o) => o.choiceId),
        selectedOptions: selected,
        note: init.note,
      })
    }
    return out
  })

  // Product Detail Sheet state
  const [activeProduct, setActiveProduct] = React.useState<MenuProduct | null>(null)
  const [detailQty, setDetailQty] = React.useState(1)
  const [detailOpts, setDetailOpts] = React.useState<Record<string, string>>({})
  const [detailNote, setDetailNote] = React.useState('')
  const [detailError, setDetailError] = React.useState('')

  // Cart Drawer & Submission state
  const [cartOpen, setCartOpen] = React.useState(false)
  const [submitting, setSubmitting] = React.useState(false)
  const [submitResult, setSubmitResult] = React.useState<{
    subtotal: number
    itemsCount: number
    whatsappReturnUrl: string
  } | null>(null)

  const totalCount = React.useMemo(
    () => cartLines.reduce((sum, l) => sum + l.quantity, 0),
    [cartLines],
  )
  const subtotal = React.useMemo(
    () => cartLines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0),
    [cartLines],
  )

  const activeCategory: MenuCategory | null = React.useMemo(
    () => data.categories.find((c) => c.id === selectedCatId) ?? null,
    [data.categories, selectedCatId],
  )

  const activeCategoryProducts = React.useMemo(
    () => (selectedCatId ? data.products.filter((p) => p.categoryId === selectedCatId) : []),
    [data.products, selectedCatId],
  )

  const featuredProducts = React.useMemo(
    () => getFeaturedProducts(data.products),
    [data.products],
  )

  const filteredProducts = React.useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return data.products.filter((p) => {
      const hay = `${p.name} ${p.nameEn ?? ''} ${p.description ?? ''}`.toLowerCase()
      return hay.includes(q)
    })
  }, [data.products, query])

  const localizedName = (item: { name: string; nameEn: string | null }) =>
    lang === 'en' && item.nameEn?.trim() ? item.nameEn.trim() : item.name

  const openProductDetail = (prod: MenuProduct) => {
    setActiveProduct(prod)
    setDetailQty(1)
    setDetailNote('')
    setDetailError('')
    const defaults: Record<string, string> = {}
    for (const g of prod.options ?? []) {
      if (g.required && g.choices.length === 1 && g.choices[0]) {
        defaults[g.id] = g.choices[0].id
      }
    }
    setDetailOpts(defaults)
  }

  const computeDetailPricing = (prod: MenuProduct) => {
    const optionIds = Object.values(detailOpts).filter(Boolean)
    const { selected, priceDeltaTotal } = resolveSelectedOptions(prod.options ?? [], optionIds)
    const unitPrice = Math.max(0, prod.price + priceDeltaTotal)
    return { selected, optionIds, unitPrice }
  }

  const handleAddDetailToCart = () => {
    if (!activeProduct) return
    const groups: ProductOptionGroup[] = activeProduct.options ?? []
    for (const g of groups) {
      if (g.required && g.choices.length > 0 && !detailOpts[g.id]) {
        setDetailError(
          lang === 'en' ? `Please select "${g.title}".` : `Merci de choisir « ${g.title} ».`,
        )
        return
      }
    }

    const { selected, optionIds, unitPrice } = computeDetailPricing(activeProduct)
    const cleanNote = detailNote.trim().slice(0, 160)
    const sig = computeItemSignature(selected, cleanNote)
    const lineKey = `${activeProduct.productNumber}::${sig}`

    setCartLines((prev) => {
      const idx = prev.findIndex((l) => l.key === lineKey)
      if (idx >= 0) {
        return prev.map((l, i) =>
          i === idx ? { ...l, quantity: Math.min(50, l.quantity + detailQty) } : l,
        )
      }
      return [
        ...prev,
        {
          key: lineKey,
          productNumber: activeProduct.productNumber,
          name: activeProduct.name,
          nameEn: activeProduct.nameEn,
          basePrice: activeProduct.price,
          unitPrice,
          quantity: detailQty,
          optionIds,
          selectedOptions: selected,
          note: cleanNote,
        },
      ]
    })

    const addedName = localizedName(activeProduct)
    setActiveProduct(null)
    showToast(lang === 'en' ? `Added ${addedName}` : `${addedName} ajouté au panier`)
  }

  const updateCartLineQty = (key: string, delta: number) => {
    setCartLines((prev) =>
      prev
        .map((l) => (l.key === key ? { ...l, quantity: Math.min(50, l.quantity + delta) } : l))
        .filter((l) => l.quantity > 0),
    )
  }

  const removeCartLine = (key: string) => {
    setCartLines((prev) => prev.filter((l) => l.key !== key))
  }

  const handleSubmitOrder = async () => {
    if (cartLines.length === 0) return

    if (data.session.authenticated && search.t) {
      setSubmitting(true)
      try {
        const res = await submitMiniAppCartFn({
          data: {
            slug: data.merchant.slug,
            token: search.t,
            items: cartLines.map((l) => ({
              productNumber: l.productNumber,
              quantity: l.quantity,
              optionIds: l.optionIds,
              note: l.note,
            })),
          },
        })
        setCartOpen(false)
        setSubmitResult(res)
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Erreur envoi commande.', 'error')
      } finally {
        setSubmitting(false)
      }
      return
    }

    // Public browser share link fallback -> open wa.me with structured order text
    const text = buildPublicWhatsAppOrderText({
      merchantName: data.merchant.name,
      items: cartLines.map((l) => ({
        productNumber: l.productNumber,
        name: localizedName(l),
        quantity: l.quantity,
        optionLabels: l.selectedOptions.map((o) => o.choiceLabel),
        note: l.note,
      })),
      lang,
    })

    const digits = data.displayPhone.replace(/\D/g, '')
    if (digits.length >= 7) {
      window.location.href = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
    } else {
      await navigator.clipboard?.writeText(text).catch(() => {})
      showToast(
        lang === 'en'
          ? 'Order text copied! Paste it in the WhatsApp chat.'
          : 'Commande copiée ! Colle-la dans la discussion WhatsApp.',
      )
    }
  }

  const renderThumb = (thumbBase64: string | null | undefined, alt: string) => {
    if (thumbBase64?.trim()) {
      return (
        <img
          src={`data:image/jpeg;base64,${thumbBase64.trim()}`}
          alt={alt}
          className="h-14 w-14 shrink-0 rounded-[10px] border border-[#EBEBEB] object-cover"
        />
      )
    }
    return (
      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[10px] border border-[#EBEBEB] bg-[#F7F7F7] text-[#606060]">
        <UtensilsCrossed className="h-5 w-5" />
      </div>
    )
  }

  if (submitResult) {
    return (
      <div className="min-h-screen bg-[#0B141A] text-[#E9EDEF]">
        <div className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-6 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#00A884]/15 text-[#00A884]">
            <CheckCircle2 className="h-9 w-9" />
          </div>
          <h1 className="mt-5 text-[22px] font-bold">
            {lang === 'en' ? 'Order sent to WhatsApp!' : 'Commande transmise sur WhatsApp !'}
          </h1>
          <p className="mt-2 text-[14px] leading-relaxed text-[#8696A0]">
            {lang === 'en'
              ? `${submitResult.itemsCount} item(s) saved (${formatMoney(submitResult.subtotal, data.merchant.currency)}). Return to WhatsApp to choose delivery & payment.`
              : `${submitResult.itemsCount} article(s) enregistré(s) (${formatMoney(submitResult.subtotal, data.merchant.currency)}). Retourne dans WhatsApp pour finaliser la livraison et le paiement.`}
          </p>
          <a
            href={submitResult.whatsappReturnUrl}
            className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#00A884] px-5 py-3.5 text-[15px] font-semibold text-[#0B141A] shadow-lg transition hover:bg-[#06CF9C]"
          >
            {lang === 'en' ? 'Back to WhatsApp chat' : 'Retourner sur WhatsApp'}
            <ExternalLink className="h-4 w-4" />
          </a>
          <button
            type="button"
            onClick={() => setSubmitResult(null)}
            className="mt-4 text-[13px] font-medium text-[#8696A0] hover:text-[#E9EDEF]"
          >
            {lang === 'en' ? 'Modify my selection' : 'Modifier ma sélection'}
          </button>
          <p className="mt-8 text-[11px] text-[#667781]">powered by {data.brandName}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-white text-[#191919] sm:bg-[#F7F7F7]">
      <div className="mx-auto flex min-h-screen max-w-md flex-col bg-white pb-24 sm:shadow-sm">
        {/* DoorDash Light Storefront Header */}
        <header className="bg-white">
          {/* Cover Banner */}
          <div className="relative h-40 w-full overflow-hidden bg-gradient-to-br from-[#EB1700] via-[#D91400] to-[#990F00] sm:h-44">
            {data.merchant.coverImageUrl ? (
              <img
                src={data.merchant.coverImageUrl}
                alt={data.merchant.name}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#EB1700] via-[#D91400] to-[#8F0E00] opacity-90">
                <UtensilsCrossed className="h-12 w-12 text-white/30" />
              </div>
            )}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-black/20" />

            {/* Top Floating Controls */}
            <div className="absolute top-3 right-3 left-3 flex items-center justify-between gap-2">
              <div>
                {(activeCategory || query) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCatId(null)
                      setQuery('')
                    }}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-[#191919] shadow-md backdrop-blur transition hover:bg-white"
                    aria-label="Retour"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLang((l) => (l === 'fr' ? 'en' : 'fr'))}
                  className="rounded-full bg-white/95 px-3 py-1.5 text-[11px] font-bold text-[#191919] shadow-md backdrop-blur transition hover:bg-white"
                >
                  {lang === 'fr' ? 'EN' : 'FR'}
                </button>
                <button
                  type="button"
                  onClick={() => setCartOpen(true)}
                  aria-label={lang === 'en' ? 'Open cart' : 'Ouvrir le panier'}
                  className="relative flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-[#191919] shadow-md backdrop-blur transition hover:bg-white"
                >
                  <ShoppingCart className="h-4 w-4" />
                  {totalCount > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#EB1700] px-1 text-[10px] font-bold text-white shadow">
                      {totalCount}
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Overlapping Store Logo + Metadata */}
          <div className="px-4 pb-3">
            <div className="-mt-8 flex items-end justify-between gap-3">
              {data.merchant.logoImageUrl ? (
                <img
                  src={data.merchant.logoImageUrl}
                  alt={`Logo ${data.merchant.name}`}
                  className="relative z-10 h-16 w-16 rounded-full border-[3px] border-white bg-white object-cover shadow-md"
                />
              ) : (
                <div className="relative z-10 flex h-16 w-16 items-center justify-center rounded-full border-[3px] border-white bg-[#EB1700] text-white shadow-md">
                  <Store className="h-7 w-7" />
                </div>
              )}

              <span
                className={`mb-1 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                  data.merchant.isOpen
                    ? 'bg-[#E6F7ED] text-[#0D7A3E]'
                    : 'bg-[#FDECEE] text-[#C8102E]'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    data.merchant.isOpen ? 'bg-[#0D7A3E]' : 'bg-[#C8102E]'
                  }`}
                />
                {data.merchant.isOpen
                  ? lang === 'en'
                    ? 'Open'
                    : 'Ouvert'
                  : lang === 'en'
                    ? 'Closed'
                    : 'Fermé'}
              </span>
            </div>

            <h1 className="mt-2.5 text-[22px] leading-tight font-extrabold tracking-tight text-[#191919]">
              {activeCategory ? localizedName(activeCategory) : data.merchant.name}
            </h1>

            {(data.merchant.addressText ||
              data.merchant.deliveryTimeText ||
              data.merchant.openingHoursText) && (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#606060]">
                {data.merchant.addressText && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-[#606060]" />
                    {data.merchant.addressText}
                  </span>
                )}
                {(data.merchant.deliveryTimeText || data.merchant.openingHoursText) && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-[#606060]" />
                    {[data.merchant.deliveryTimeText, data.merchant.openingHoursText]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
              </div>
            )}

            {/* Instant Search Bar */}
            <div className="relative mt-3.5">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#606060]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  lang === 'en' ? 'Search a dish or drink...' : 'Rechercher un plat, une boisson...'
                }
                className="w-full rounded-full border border-[#EBEBEB] bg-[#F7F7F7] py-2.5 pr-9 pl-10 text-[14px] text-[#191919] placeholder-[#606060] transition focus:border-[#191919] focus:bg-white focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={lang === 'en' ? 'Clear search' : 'Effacer la recherche'}
                  className="absolute top-1/2 right-2.5 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-[#606060] hover:bg-[#EBEBEB] hover:text-[#191919]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Closed banner */}
        {!data.merchant.isOpen && (
          <div className="mx-4 mt-2 flex items-start gap-2.5 rounded-xl border border-[#F5C2C7] bg-[#FDECEE] px-3.5 py-2.5 text-[12px] text-[#842029]">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#EB1700]" />
            <div>
              <p className="font-semibold">
                {lang === 'en' ? 'Store currently closed' : 'Boutique actuellement fermée'}
              </p>
              {data.merchant.openingHoursText && (
                <p className="mt-0.5 text-[#842029]/80">{data.merchant.openingHoursText}</p>
              )}
            </div>
          </div>
        )}

        {/* Main Content */}
        <main className="flex-1 px-4 pt-3">
          {/* Horizontal Category Visual Strip */}
          {data.categories.length > 0 && !query.trim() && (
            <section aria-label={lang === 'en' ? 'Categories' : 'Catégories'} className="pb-4">
              <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
                {data.categories.map((cat) => {
                  const title = localizedName(cat)
                  const visual = resolveCategoryVisual(cat)
                  const isActive = selectedCatId === cat.id
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCatId(cat.id)}
                      className="flex w-[72px] shrink-0 flex-col items-center gap-1.5 text-center"
                    >
                      <div
                        className={`flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border transition ${
                          isActive
                            ? 'border-[#EB1700] bg-[#FFF5F5] ring-2 ring-[#EB1700]/20'
                            : 'border-[#EBEBEB] bg-[#F7F7F7] hover:border-[#D4D4D4]'
                        }`}
                      >
                        {visual.kind === 'image' ? (
                          <img
                            src={visual.src}
                            alt={title}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="text-[26px] leading-none" aria-hidden="true">
                            {visual.emoji}
                          </span>
                        )}
                      </div>
                      <span className="line-clamp-2 text-[11px] leading-tight font-semibold text-[#191919]">
                        {title}
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>
          )}

          {!query.trim() ? (
            <div className="space-y-2.5">
              {/* Conditional Featured / Promos Carousel */}
              <FeaturedCarousel
                products={featuredProducts}
                currency={data.merchant.currency}
                lang={lang}
                isOpen={data.merchant.isOpen}
                formatPrice={formatMoney}
                onSelectProduct={(prod) => openProductDetail(prod)}
                onAddProduct={(prod) => openProductDetail(prod)}
              />

              {/* Categories / quick browse placeholder until Menu complet in Ticket 05 */}
              {data.categories.length === 0 && (
                <div className="rounded-xl border border-[#EBEBEB] bg-[#F7F7F7] p-8 text-center text-[13px] text-[#606060]">
                  {lang === 'en'
                    ? 'No menu items available right now.'
                    : 'Aucun article disponible pour le moment.'}
                </div>
              )}
              {data.products.length > 0 && (
                <div className="divide-y divide-[#EBEBEB] overflow-hidden rounded-xl border border-[#EBEBEB] bg-white">
                  {data.products.map((prod) => {
                    const pName = localizedName(prod)
                    const hasOpts = (prod.options?.length ?? 0) > 0
                    const inCartQty = cartLines
                      .filter((l) => l.productNumber === prod.productNumber)
                      .reduce((s, l) => s + l.quantity, 0)

                    return (
                      <button
                        key={prod.id}
                        type="button"
                        onClick={() => openProductDetail(prod)}
                        className="flex w-full items-start justify-between gap-3 px-3.5 py-3 text-left transition hover:bg-[#F7F7F7]"
                      >
                        <div className="flex min-w-0 items-start gap-3">
                          {renderThumb(prod.imageThumbBase64, pName)}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[15px] font-medium text-[#191919]">
                                {pName}
                              </span>
                              {inCartQty > 0 && (
                                <span className="rounded bg-[#EB1700]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#EB1700]">
                                  ×{inCartQty}
                                </span>
                              )}
                            </div>
                            {prod.description?.trim() && (
                              <p className="mt-0.5 line-clamp-2 text-[12px] text-[#606060]">
                                {prod.description.trim()}
                              </p>
                            )}
                            {hasOpts && (
                              <span className="mt-1 inline-block text-[11px] font-medium text-[#EB1700]">
                                {lang === 'en' ? 'Customizable options' : 'Options disponibles'}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          <span className="text-[13px] font-semibold text-[#191919] tabular-nums">
                            {formatMoney(prod.price, data.merchant.currency)}
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="px-1 text-[12px] font-medium text-[#606060]">
                {lang === 'en'
                  ? `${filteredProducts.length} result(s)`
                  : `${filteredProducts.length} résultat(s)`}
              </p>

              {filteredProducts.length === 0 ? (
                <div className="rounded-xl border border-[#EBEBEB] bg-[#F7F7F7] p-8 text-center text-[13px] text-[#606060]">
                  {lang === 'en' ? 'No matching items.' : 'Aucun article trouvé.'}
                </div>
              ) : (
                <div className="divide-y divide-[#EBEBEB] overflow-hidden rounded-xl border border-[#EBEBEB] bg-white">
                  {filteredProducts.map((prod) => {
                    const pName = localizedName(prod)
                    const hasOpts = (prod.options?.length ?? 0) > 0
                    const inCartQty = cartLines
                      .filter((l) => l.productNumber === prod.productNumber)
                      .reduce((s, l) => s + l.quantity, 0)

                    return (
                      <button
                        key={prod.id}
                        type="button"
                        onClick={() => openProductDetail(prod)}
                        className="flex w-full items-start justify-between gap-3 px-3.5 py-3 text-left transition hover:bg-[#F7F7F7]"
                      >
                        <div className="flex min-w-0 items-start gap-3">
                          {renderThumb(prod.imageThumbBase64, pName)}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[15px] font-medium text-[#191919]">
                                {pName}
                              </span>
                              {inCartQty > 0 && (
                                <span className="rounded bg-[#EB1700]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#EB1700]">
                                  ×{inCartQty}
                                </span>
                              )}
                            </div>
                            {prod.description?.trim() && (
                              <p className="mt-0.5 line-clamp-2 text-[12px] text-[#606060]">
                                {prod.description.trim()}
                              </p>
                            )}
                            {hasOpts && (
                              <span className="mt-1 inline-block text-[11px] font-medium text-[#EB1700]">
                                {lang === 'en' ? 'Customizable options' : 'Options disponibles'}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          <span className="text-[13px] font-semibold text-[#191919] tabular-nums">
                            {formatMoney(prod.price, data.merchant.currency)}
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </main>

        {/* Sticky Bottom Cart Bar */}
        {totalCount > 0 && (
          <div className="fixed right-0 bottom-0 left-0 z-30 border-t border-[#222E35] bg-[#111B21]/95 px-4 py-3 backdrop-blur">
            <div className="mx-auto max-w-md">
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className="flex w-full items-center justify-between rounded-full bg-[#00A884] px-5 py-3 text-[14px] font-bold text-[#0B141A] shadow-lg transition hover:bg-[#06CF9C]"
              >
                <span className="flex items-center gap-2">
                  <ShoppingCart className="h-4 w-4" />
                  {lang === 'en' ? 'My order' : 'Ma commande'} ({totalCount})
                </span>
                <span className="tabular-nums">
                  {formatMoney(subtotal, data.merchant.currency)} →
                </span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Category 2-column Popover */}
      {activeCategory && !query.trim() && (
        <CategoryPopover
          category={activeCategory}
          products={activeCategoryProducts}
          currency={data.merchant.currency}
          lang={lang}
          isOpen={data.merchant.isOpen}
          formatPrice={formatMoney}
          onClose={() => setSelectedCatId(null)}
          onSelectProduct={(prod) => openProductDetail(prod)}
          onAddProduct={(prod) => openProductDetail(prod)}
        />
      )}

      {/* Product Detail Bottom Sheet */}
      {activeProduct && (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 backdrop-blur-[1px] sm:items-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveProduct(null)
          }}
        >
          <div className="flex max-h-[90vh] w-full max-w-md flex-col rounded-t-2xl border border-[#222E35] bg-[#111B21] text-[#E9EDEF] sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-[#222E35] px-4 py-3">
              <h2 className="truncate text-[16px] font-semibold">
                {localizedName(activeProduct)}
              </h2>
              <button
                type="button"
                onClick={() => setActiveProduct(null)}
                className="rounded-full p-1 text-[#8696A0] hover:bg-[#1F2C34] hover:text-[#E9EDEF]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
              {activeProduct.imageThumbBase64?.trim() && (
                <img
                  src={`data:image/jpeg;base64,${activeProduct.imageThumbBase64.trim()}`}
                  alt={localizedName(activeProduct)}
                  className="mx-auto h-44 w-full rounded-xl border border-[#2A3942] object-cover"
                />
              )}

              <div>
                <p className="text-[18px] font-bold text-[#00A884] tabular-nums">
                  {formatMoney(
                    computeDetailPricing(activeProduct).unitPrice,
                    data.merchant.currency,
                  )}
                </p>
                {activeProduct.description?.trim() && (
                  <p className="mt-1 text-[13px] leading-relaxed text-[#8696A0]">
                    {activeProduct.description.trim()}
                  </p>
                )}
              </div>

              {/* Quantity stepper */}
              <div className="flex items-center justify-between rounded-xl border border-[#2A3942] bg-[#1F2C34] px-3.5 py-2.5">
                <span className="text-[14px] font-medium">
                  {lang === 'en' ? 'Quantity' : 'Quantité'}
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setDetailQty((q) => Math.max(1, q - 1))}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-[#3B4A54] bg-[#111B21] text-[#E9EDEF]"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="w-6 text-center text-[15px] font-bold tabular-nums">
                    {detailQty}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDetailQty((q) => Math.min(50, q + 1))}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-[#3B4A54] bg-[#111B21] text-[#E9EDEF]"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Option Groups */}
              {(activeProduct.options ?? []).map((group) => (
                <div key={group.id} className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[14px] font-semibold text-[#E9EDEF]">
                      {group.title}
                    </span>
                    {group.required && (
                      <span className="rounded bg-[#00A884]/20 px-2 py-0.5 text-[10px] font-semibold text-[#00A884]">
                        {lang === 'en' ? 'Required' : 'Obligatoire'}
                      </span>
                    )}
                  </div>

                  <div className="divide-y divide-[#222E35] overflow-hidden rounded-xl border border-[#2A3942] bg-[#1F2C34]">
                    {group.choices.map((choice) => {
                      const picked = detailOpts[group.id] === choice.id
                      return (
                        <label
                          key={choice.id}
                          className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-[#2A3942]"
                        >
                          <div className="flex items-center gap-3">
                            <input
                              type="radio"
                              name={`opt_${group.id}`}
                              checked={picked}
                              onChange={() => {
                                setDetailError('')
                                setDetailOpts((prev) => ({ ...prev, [group.id]: choice.id }))
                              }}
                              className="h-4 w-4 accent-[#00A884]"
                            />
                            <span className="text-[14px] text-[#E9EDEF]">{choice.label}</span>
                          </div>
                          {choice.priceDelta > 0 && (
                            <span className="text-[12px] font-medium text-[#8696A0] tabular-nums">
                              +{formatMoney(choice.priceDelta, data.merchant.currency)}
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
                  className="block text-[12px] font-medium text-[#8696A0]"
                >
                  {lang === 'en'
                    ? 'Kitchen note (optional, e.g. no pepper)'
                    : 'Note cuisine (optionnel, ex : sans piment)'}
                </label>
                <input
                  id="miniapp-note"
                  type="text"
                  maxLength={160}
                  value={detailNote}
                  onChange={(e) => setDetailNote(e.target.value)}
                  placeholder={lang === 'en' ? 'Well done, no onion...' : 'Sans piment, bien cuit...'}
                  className="w-full rounded-xl border border-[#2A3942] bg-[#202C33] px-3.5 py-2.5 text-[13px] text-[#E9EDEF] placeholder-[#667781] focus:border-[#00A884] focus:outline-none"
                />
              </div>

              {detailError && (
                <p className="rounded-lg bg-[#F15C6D]/15 px-3 py-2 text-[12px] font-medium text-[#FFD1D7]">
                  {detailError}
                </p>
              )}
            </div>

            <div className="border-t border-[#222E35] p-4">
              <button
                type="button"
                disabled={!data.merchant.isOpen}
                onClick={handleAddDetailToCart}
                className="w-full rounded-full bg-[#00A884] py-3.5 text-[15px] font-bold text-[#0B141A] transition hover:bg-[#06CF9C] disabled:opacity-50"
              >
                {lang === 'en' ? 'Add' : 'Valider'} ·{' '}
                {formatMoney(
                  computeDetailPricing(activeProduct).unitPrice * detailQty,
                  data.merchant.currency,
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cart Review Bottom Sheet */}
      {cartOpen && (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 backdrop-blur-[1px] sm:items-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCartOpen(false)
          }}
        >
          <div className="flex max-h-[90vh] w-full max-w-md flex-col rounded-t-2xl border border-[#222E35] bg-[#111B21] text-[#E9EDEF] sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-[#222E35] px-4 py-3">
              <h2 className="text-[16px] font-semibold">
                {lang === 'en' ? 'My order' : 'Ma commande'}
              </h2>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="rounded-full p-1 text-[#8696A0] hover:bg-[#1F2C34] hover:text-[#E9EDEF]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 divide-y divide-[#222E35] overflow-y-auto px-4 py-2">
              {cartLines.length === 0 ? (
                <p className="py-8 text-center text-[13px] text-[#8696A0]">
                  {lang === 'en' ? 'Your cart is empty.' : 'Votre panier est vide.'}
                </p>
              ) : (
                cartLines.map((line) => {
                  const prod = productByNum.get(line.productNumber)
                  const name = prod ? localizedName(prod) : localizedName(line)
                  const mods = formatItemModifiersText(line.selectedOptions, line.note, lang)
                  return (
                    <div key={line.key} className="flex items-start justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-[#E9EDEF]">{name}</p>
                        {mods && <p className="mt-0.5 text-[12px] text-[#8696A0]">{mods}</p>}
                        <p className="mt-1 text-[13px] font-medium text-[#00A884] tabular-nums">
                          {formatMoney(line.unitPrice * line.quantity, data.merchant.currency)}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => updateCartLineQty(line.key, -1)}
                          className="flex h-7 w-7 items-center justify-center rounded-full border border-[#3B4A54] bg-[#1F2C34] text-[#E9EDEF]"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-5 text-center text-[13px] font-bold tabular-nums">
                          {line.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateCartLineQty(line.key, 1)}
                          className="flex h-7 w-7 items-center justify-center rounded-full border border-[#3B4A54] bg-[#1F2C34] text-[#E9EDEF]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeCartLine(line.key)}
                          className="ml-1 rounded p-1 text-[#8696A0] hover:text-[#F15C6D]"
                          aria-label="Retirer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            {cartLines.length > 0 && (
              <div className="space-y-3 border-t border-[#222E35] p-4">
                <div className="flex items-center justify-between text-[15px] font-bold">
                  <span>{lang === 'en' ? 'Subtotal' : 'Sous-total'}</span>
                  <span className="tabular-nums">
                    {formatMoney(subtotal, data.merchant.currency)}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={submitting || !data.merchant.isOpen}
                  onClick={handleSubmitOrder}
                  className="w-full rounded-full bg-[#00A884] py-3.5 text-[15px] font-bold text-[#0B141A] transition hover:bg-[#06CF9C] disabled:opacity-50"
                >
                  {submitting
                    ? lang === 'en'
                      ? 'Sending to WhatsApp...'
                      : 'Envoi vers WhatsApp...'
                    : data.session.authenticated && search.t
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
      )}
    </div>
  )
}
