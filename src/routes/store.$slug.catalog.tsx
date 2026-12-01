import * as React from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Edit3, Image as ImageIcon, Plus, Sparkles, Trash2, Upload, X } from 'lucide-react'
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  FormField,
  Input,
  Modal,
  Tabs,
  Textarea,
  useToast,
  type DataTableColumn,
} from '@/components/ui'
import { compressImageFileToBase64, uploadCompressedMediaToR2 } from '@/lib/image-compress'
import type { ProductOptionGroup } from '@/lib/product-options'
import { CATEGORY_ICON_KEYS, CATEGORY_VISUAL_REGISTRY } from '@/lib/storefront'
import {
  deleteCategoryFn,
  deleteProductFn,
  getStoreCatalogFn,
  saveCategoryFn,
  saveProductFn,
  seedStoreCatalogFn,
} from '@/server/store.functions'

export const Route = createFileRoute('/store/$slug/catalog')({
  loader: async ({ params }) => {
    return await getStoreCatalogFn({ data: { slug: params.slug } })
  },
  component: StoreCatalogPage,
})

type Category = Awaited<ReturnType<typeof getStoreCatalogFn>>[number]
type Product = Category['products'][number]

function StoreCatalogPage() {
  const { slug } = Route.useParams()
  const categories = Route.useLoaderData()
  const router = useRouter()
  const { showToast } = useToast()

  const [activeCatId, setActiveCatId] = React.useState<string>(categories[0]?.id ?? '')

  React.useEffect(() => {
    if (categories.length > 0 && !categories.some((c) => c.id === activeCatId)) {
      setActiveCatId(categories[0].id)
    }
  }, [categories, activeCatId])

  const activeCategory = categories.find((c) => c.id === activeCatId) ?? null

  // Category modal
  const [catModalOpen, setCatModalOpen] = React.useState(false)
  const [catSaving, setCatSaving] = React.useState(false)
  const [catCompressing, setCatCompressing] = React.useState(false)
  const [catForm, setCatForm] = React.useState({
    id: undefined as string | undefined,
    name: '',
    nameEn: '',
    icon: '',
    imageUrl: '',
    imageThumbBase64: '',
    sortOrder: 0,
  })

  // Product modal
  const [prodModalOpen, setProdModalOpen] = React.useState(false)
  const [prodSaving, setProdSaving] = React.useState(false)
  const [prodCompressing, setProdCompressing] = React.useState(false)
  const [prodForm, setProdForm] = React.useState({
    id: undefined as string | undefined,
    categoryId: '',
    productNumber: '' as string | number,
    name: '',
    nameEn: '',
    description: '',
    price: 0,
    originalPrice: '' as string | number,
    isFeatured: false,
    promoBadge: '',
    imageUrl: '',
    imageThumbBase64: '',
    options: [] as ProductOptionGroup[],
    isActive: true,
    sortOrder: 0,
  })

  // Delete dialogs
  const [deleteCatTarget, setDeleteCatTarget] = React.useState<Category | null>(null)
  const [deleteProdTarget, setDeleteProdTarget] = React.useState<Product | null>(null)
  const [deleting, setDeleting] = React.useState(false)
  const [seeding, setSeeding] = React.useState(false)

  const handleSeedCatalog = async () => {
    setSeeding(true)
    try {
      await seedStoreCatalogFn({ data: { slug } })
      showToast('Menu par defaut importe.')
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur import.', 'error')
    } finally {
      setSeeding(false)
    }
  }

  const openCategoryModal = (cat?: Category) => {
    if (cat) {
      setCatForm({
        id: cat.id,
        name: cat.name,
        nameEn: cat.nameEn,
        icon: cat.icon ?? '',
        imageUrl: cat.imageUrl ?? '',
        imageThumbBase64: cat.imageThumbBase64 ?? '',
        sortOrder: cat.sortOrder,
      })
    } else {
      setCatForm({
        id: undefined,
        name: '',
        nameEn: '',
        icon: '',
        imageUrl: '',
        imageThumbBase64: '',
        sortOrder: categories.length + 1,
      })
    }
    setCatModalOpen(true)
  }

  const handleCategoryImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setCatCompressing(true)
    try {
      const [r2Result, thumbResult] = await Promise.all([
        uploadCompressedMediaToR2(slug, file, 'categories'),
        compressImageFileToBase64(file),
      ])
      setCatForm((p) => ({
        ...p,
        imageUrl: r2Result.url,
        imageThumbBase64: thumbResult.base64,
      }))
      showToast(
        `Photo categorie R2 (${Math.ceil(r2Result.bytes / 1024)} Ko) + miniature Flow (${Math.ceil(thumbResult.bytes / 1024)} Ko) pretes.`,
      )
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur compression/envoi image.', 'error')
    } finally {
      setCatCompressing(false)
    }
  }

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault()
    setCatSaving(true)
    try {
      const saved = await saveCategoryFn({ data: { slug, ...catForm } })
      setActiveCatId(saved.id)
      setCatModalOpen(false)
      showToast('Categorie enregistree.')
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur categorie.', 'error')
    } finally {
      setCatSaving(false)
    }
  }

  const openProductModal = (prod?: Product) => {
    if (!activeCategory) return
    if (prod) {
      setProdForm({
        id: prod.id,
        categoryId: prod.categoryId,
        productNumber: prod.productNumber,
        name: prod.name,
        nameEn: prod.nameEn,
        description: prod.description,
        price: prod.price,
        originalPrice: prod.originalPrice !== null ? String(prod.originalPrice) : '',
        isFeatured: Boolean(prod.isFeatured),
        promoBadge: prod.promoBadge ?? '',
        imageUrl: prod.imageUrl ?? '',
        imageThumbBase64: prod.imageThumbBase64 ?? '',
        options: Array.isArray(prod.options)
          ? prod.options.map((g) => ({
              ...g,
              choices: g.choices.map((c) => ({ ...c })),
            }))
          : [],
        isActive: prod.isActive,
        sortOrder: prod.sortOrder,
      })
    } else {
      setProdForm({
        id: undefined,
        categoryId: activeCategory.id,
        productNumber: '',
        name: '',
        nameEn: '',
        description: '',
        price: 0,
        originalPrice: '',
        isFeatured: false,
        promoBadge: '',
        imageUrl: '',
        imageThumbBase64: '',
        options: [],
        isActive: true,
        sortOrder: activeCategory.products.length + 1,
      })
    }
    setProdModalOpen(true)
  }

  const handleProductImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setProdCompressing(true)
    try {
      const [r2Result, thumbResult] = await Promise.all([
        uploadCompressedMediaToR2(slug, file, 'products'),
        compressImageFileToBase64(file),
      ])
      setProdForm((p) => ({
        ...p,
        imageUrl: r2Result.url,
        imageThumbBase64: thumbResult.base64,
      }))
      showToast(
        `Photo HD R2 (${Math.ceil(r2Result.bytes / 1024)} Ko) + miniature Flow (${Math.ceil(thumbResult.bytes / 1024)} Ko) pretes.`,
      )
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur compression/envoi image.', 'error')
    } finally {
      setProdCompressing(false)
    }
  }

  const makeOptionId = () => `opt_${Math.random().toString(36).slice(2, 10)}`

  const addOptionGroup = () => {
    setProdForm((p) => ({
      ...p,
      options: [
        ...p.options,
        {
          id: makeOptionId(),
          title: '',
          required: false,
          choices: [{ id: makeOptionId(), label: '', priceDelta: 0 }],
        },
      ],
    }))
  }

  const removeOptionGroup = (groupIdx: number) => {
    setProdForm((p) => ({
      ...p,
      options: p.options.filter((_, idx) => idx !== groupIdx),
    }))
  }

  const updateOptionGroup = (groupIdx: number, patch: Partial<ProductOptionGroup>) => {
    setProdForm((p) => ({
      ...p,
      options: p.options.map((g, idx) => (idx === groupIdx ? { ...g, ...patch } : g)),
    }))
  }

  const addOptionChoice = (groupIdx: number) => {
    setProdForm((p) => ({
      ...p,
      options: p.options.map((g, idx) =>
        idx === groupIdx
          ? { ...g, choices: [...g.choices, { id: makeOptionId(), label: '', priceDelta: 0 }] }
          : g,
      ),
    }))
  }

  const updateOptionChoice = (
    groupIdx: number,
    choiceIdx: number,
    patch: { label?: string; priceDelta?: number },
  ) => {
    setProdForm((p) => ({
      ...p,
      options: p.options.map((g, gIdx) =>
        gIdx === groupIdx
          ? {
              ...g,
              choices: g.choices.map((c, cIdx) => (cIdx === choiceIdx ? { ...c, ...patch } : c)),
            }
          : g,
      ),
    }))
  }

  const removeOptionChoice = (groupIdx: number, choiceIdx: number) => {
    setProdForm((p) => ({
      ...p,
      options: p.options.map((g, gIdx) =>
        gIdx === groupIdx
          ? { ...g, choices: g.choices.filter((_, cIdx) => cIdx !== choiceIdx) }
          : g,
      ),
    }))
  }

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault()
    setProdSaving(true)
    try {
      await saveProductFn({
        data: {
          slug,
          id: prodForm.id,
          categoryId: prodForm.categoryId,
          productNumber: prodForm.productNumber ? Number(prodForm.productNumber) : undefined,
          name: prodForm.name,
          nameEn: prodForm.nameEn,
          description: prodForm.description,
          price: Number(prodForm.price),
          originalPrice:
            String(prodForm.originalPrice).trim() !== ''
              ? Number(prodForm.originalPrice)
              : null,
          isFeatured: prodForm.isFeatured,
          promoBadge: prodForm.promoBadge,
          imageUrl: prodForm.imageUrl,
          imageThumbBase64: prodForm.imageThumbBase64,
          options: prodForm.options,
          isActive: prodForm.isActive,
          sortOrder: Number(prodForm.sortOrder),
        },
      })
      setProdModalOpen(false)
      showToast('Produit enregistre.')
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur produit.', 'error')
    } finally {
      setProdSaving(false)
    }
  }

  const handleDeleteConfirm = async () => {
    setDeleting(true)
    try {
      if (deleteCatTarget) {
        await deleteCategoryFn({ data: { slug, categoryId: deleteCatTarget.id } })
        setDeleteCatTarget(null)
        showToast('Categorie et ses produits supprimes.')
      } else if (deleteProdTarget) {
        await deleteProductFn({ data: { slug, productId: deleteProdTarget.id } })
        setDeleteProdTarget(null)
        showToast('Produit supprime.')
      }
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur suppression.', 'error')
    } finally {
      setDeleting(false)
    }
  }

  const columns: DataTableColumn<Product>[] = [
    {
      key: 'number',
      header: '#',
      render: (row) => <span className="text-[#697386] tabular-nums">{row.productNumber}</span>,
    },
    {
      key: 'name',
      header: 'Produit',
      render: (row) => (
        <div className="flex items-center gap-3">
          {row.imageUrl || row.imageThumbBase64 ? (
            <img
              src={row.imageUrl || `data:image/jpeg;base64,${row.imageThumbBase64}`}
              alt={row.name}
              className="h-9 w-9 shrink-0 rounded-[6px] border border-[#E5E7EB] object-cover"
            />
          ) : (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] border border-[#E5E7EB] bg-[#F7F9FC] text-[#8792A2]">
              <ImageIcon className="h-4 w-4" />
            </div>
          )}
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-[#1A1F36]">{row.name}</span>
              {row.isFeatured && <Badge variant="warning">Vedette</Badge>}
              {row.promoBadge && <Badge variant="neutral">{row.promoBadge}</Badge>}
              {(row.options?.length ?? 0) > 0 && (
                <Badge variant="neutral">{row.options.length} option(s)</Badge>
              )}
            </div>
            {row.nameEn && <div className="text-[11px] text-[#697386]">{row.nameEn}</div>}
          </div>
        </div>
      ),
    },
    {
      key: 'description',
      header: 'Description',
      render: (row) => (
        <span className="block max-w-[260px] truncate text-[#697386]">
          {row.description || '-'}
        </span>
      ),
    },
    {
      key: 'price',
      header: 'Prix',
      render: (row) => (
        <span className="font-medium text-[#1A1F36] tabular-nums">
          {row.price.toLocaleString('fr-FR')} FCFA
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Statut',
      render: (row) => (
        <Badge variant={row.isActive ? 'success' : 'neutral'}>
          {row.isActive ? 'Actif' : 'Inactif'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button variant="ghost" size="sm" onClick={() => openProductModal(row)}>
            Modifier
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setDeleteProdTarget(row)}
            className="text-[#B3063D] hover:bg-[#FDF2F8]"
          >
            Supprimer
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold tracking-tight text-[#1A1F36]">Catalogue</h1>
          <p className="mt-0.5 text-[13px] text-[#697386]">
            Gerez vos categories et produits proposes par le bot WhatsApp.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {categories.length === 0 && (
            <Button
              variant="secondary"
              size="sm"
              icon={<Sparkles className="h-3.5 w-3.5" />}
              loading={seeding}
              onClick={handleSeedCatalog}
            >
              Importer le menu par defaut
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            icon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => openCategoryModal()}
          >
            Nouvelle categorie
          </Button>
          {activeCategory && (
            <Button
              variant="primary"
              size="sm"
              icon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => openProductModal()}
            >
              Ajouter un produit
            </Button>
          )}
        </div>
      </div>

      {categories.length === 0 ? (
        <div className="rounded-[8px] border border-[#E5E7EB] bg-white p-12 text-center">
          <p className="text-[15px] font-semibold text-[#1A1F36]">Catalogue vide</p>
          <p className="mt-1 text-[13px] text-[#697386]">
            Creez votre premiere categorie ou importez les plats camerounais par defaut.
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <Button variant="secondary" size="sm" loading={seeding} onClick={handleSeedCatalog}>
              Importer le menu par defaut
            </Button>
            <Button variant="primary" size="sm" onClick={() => openCategoryModal()}>
              + Creer une categorie
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs
              className="flex-1"
              activeId={activeCategory?.id ?? ''}
              onChange={setActiveCatId}
              items={categories.map((c) => ({
                id: c.id,
                label: c.name,
                count: c.products.length,
              }))}
            />
            {activeCategory && (
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Edit3 className="h-3.5 w-3.5" />}
                  onClick={() => openCategoryModal(activeCategory)}
                >
                  Renommer
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Trash2 className="h-3.5 w-3.5" />}
                  onClick={() => setDeleteCatTarget(activeCategory)}
                  className="text-[#B3063D] hover:bg-[#FDF2F8]"
                >
                  Supprimer
                </Button>
              </div>
            )}
          </div>

          <DataTable
            columns={columns}
            rows={activeCategory?.products ?? []}
            rowKey={(row) => row.id}
            emptyTitle="Aucun produit dans cette categorie"
            emptyDescription="Ajoutez un premier produit pour le rendre commandable sur WhatsApp."
            emptyAction={
              <Button size="sm" onClick={() => openProductModal()}>
                + Ajouter un produit
              </Button>
            }
          />
        </>
      )}

      {/* Category Modal */}
      <Modal
        open={catModalOpen}
        title={catForm.id ? 'Modifier la categorie' : 'Nouvelle categorie'}
        onClose={() => setCatModalOpen(false)}
      >
        <form onSubmit={handleSaveCategory} className="space-y-4">
          <FormField label="Nom" htmlFor="cat-name" required>
            <Input
              id="cat-name"
              placeholder="Plats principaux"
              value={catForm.name}
              onChange={(e) => setCatForm((p) => ({ ...p, name: e.target.value }))}
              required
            />
          </FormField>
          <FormField label="Nom en anglais (optionnel)" htmlFor="cat-name-en">
            <Input
              id="cat-name-en"
              placeholder="Main courses"
              value={catForm.nameEn}
              onChange={(e) => setCatForm((p) => ({ ...p, nameEn: e.target.value }))}
            />
          </FormField>
          <FormField label="Ordre d'affichage" htmlFor="cat-sort">
            <Input
              id="cat-sort"
              type="number"
              min={0}
              value={catForm.sortOrder}
              onChange={(e) => setCatForm((p) => ({ ...p, sortOrder: Number(e.target.value) }))}
            />
          </FormField>

          <div className="space-y-2">
            <span className="block text-[12px] font-medium text-[#1A1F36]">
              Icone vitrine (si aucune photo HD n&apos;est definie)
            </span>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setCatForm((p) => ({ ...p, icon: '' }))}
                className={`rounded-[6px] border px-2.5 py-1.5 text-[12px] font-medium transition ${
                  catForm.icon === ''
                    ? 'border-[#1A1F36] bg-[#1A1F36] text-white'
                    : 'border-[#E5E7EB] bg-white text-[#444444] hover:bg-[#F7F9FC]'
                }`}
              >
                Aucune
              </button>
              {CATEGORY_ICON_KEYS.map((key) => {
                const entry = CATEGORY_VISUAL_REGISTRY[key]
                const selected = catForm.icon === key
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCatForm((p) => ({ ...p, icon: key }))}
                    className={`inline-flex items-center gap-1 rounded-[6px] border px-2.5 py-1.5 text-[12px] font-medium transition ${
                      selected
                        ? 'border-[#1A1F36] bg-[#1A1F36] text-white'
                        : 'border-[#E5E7EB] bg-white text-[#1A1F36] hover:bg-[#F7F9FC]'
                    }`}
                  >
                    <span>{entry.emoji}</span>
                    <span>{entry.labelFr}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-[12px] font-medium text-[#1A1F36]">
              Photo categorie (HD R2 + miniature &lt; 25 Ko pour WhatsApp Flow)
            </span>
            <div className="flex items-center gap-3">
              {catForm.imageUrl || catForm.imageThumbBase64 ? (
                <img
                  src={
                    catForm.imageUrl ||
                    `data:image/jpeg;base64,${catForm.imageThumbBase64}`
                  }
                  alt="Apercu"
                  className="h-12 w-12 rounded-[6px] border border-[#E5E7EB] object-cover"
                />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-[6px] border border-dashed border-[#CBD5E1] bg-[#F7F9FC] text-[#8792A2]">
                  <ImageIcon className="h-4 w-4" />
                </div>
              )}
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12px] font-medium text-[#1A1F36] hover:bg-[#F7F9FC]">
                <Upload className="h-3.5 w-3.5" />
                {catCompressing ? 'Envoi...' : 'Choisir une image'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleCategoryImageChange}
                  disabled={catCompressing}
                />
              </label>
              {(catForm.imageUrl || catForm.imageThumbBase64) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setCatForm((p) => ({ ...p, imageUrl: '', imageThumbBase64: '' }))
                  }
                >
                  Retirer
                </Button>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setCatModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" size="sm" loading={catSaving}>
              Enregistrer
            </Button>
          </div>
        </form>
      </Modal>

      {/* Product Modal */}
      <Modal
        open={prodModalOpen}
        title={prodForm.id ? 'Modifier le produit' : 'Nouveau produit'}
        onClose={() => setProdModalOpen(false)}
        maxWidthClass="max-w-2xl"
      >
        <form
          onSubmit={handleSaveProduct}
          className="max-h-[75vh] space-y-4 overflow-y-auto pr-1"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Nom" htmlFor="p-name" required>
              <Input
                id="p-name"
                value={prodForm.name}
                onChange={(e) => setProdForm((p) => ({ ...p, name: e.target.value }))}
                required
              />
            </FormField>
            <FormField label="Nom en anglais" htmlFor="p-name-en">
              <Input
                id="p-name-en"
                value={prodForm.nameEn}
                onChange={(e) => setProdForm((p) => ({ ...p, nameEn: e.target.value }))}
              />
            </FormField>
          </div>

          <FormField label="Description" htmlFor="p-desc">
            <Textarea
              id="p-desc"
              value={prodForm.description}
              onChange={(e) => setProdForm((p) => ({ ...p, description: e.target.value }))}
            />
          </FormField>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label="Prix (FCFA)" htmlFor="p-price" required>
              <Input
                id="p-price"
                type="number"
                min={0}
                value={prodForm.price}
                onChange={(e) => setProdForm((p) => ({ ...p, price: Number(e.target.value) }))}
                required
              />
            </FormField>
            <FormField label="Numero Bot" htmlFor="p-num">
              <Input
                id="p-num"
                type="number"
                min={1}
                placeholder="Auto"
                value={prodForm.productNumber}
                onChange={(e) => setProdForm((p) => ({ ...p, productNumber: e.target.value }))}
              />
            </FormField>
            <FormField label="Ordre" htmlFor="p-sort">
              <Input
                id="p-sort"
                type="number"
                min={0}
                value={prodForm.sortOrder}
                onChange={(e) => setProdForm((p) => ({ ...p, sortOrder: Number(e.target.value) }))}
              />
            </FormField>
          </div>

          <div className="space-y-2 rounded-[6px] border border-[#E5E7EB] bg-[#F7F9FC] p-3">
            <span className="block text-[12px] font-medium text-[#1A1F36]">
              Photo produit (HD R2 + miniature auto-compressee &lt; 25 Ko)
            </span>
            <div className="flex items-center gap-3">
              {prodForm.imageUrl || prodForm.imageThumbBase64 ? (
                <img
                  src={
                    prodForm.imageUrl ||
                    `data:image/jpeg;base64,${prodForm.imageThumbBase64}`
                  }
                  alt="Apercu produit"
                  className="h-14 w-14 rounded-[6px] border border-[#E5E7EB] object-cover"
                />
              ) : (
                <div className="flex h-14 w-14 items-center justify-center rounded-[6px] border border-dashed border-[#CBD5E1] bg-white text-[#8792A2]">
                  <ImageIcon className="h-5 w-5" />
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12px] font-medium text-[#1A1F36] hover:bg-[#F7F9FC]">
                  <Upload className="h-3.5 w-3.5" />
                  {prodCompressing ? 'Envoi...' : 'Importer une photo'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleProductImageChange}
                    disabled={prodCompressing}
                  />
                </label>
                {(prodForm.imageUrl || prodForm.imageThumbBase64) && (
                  <>
                    <span className="text-[11px] text-[#697386]">
                      {prodForm.imageUrl ? 'HD R2 + ' : ''}
                      ~{Math.ceil((prodForm.imageThumbBase64.length * 3) / 4 / 1024)} Ko Flow
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setProdForm((p) => ({ ...p, imageUrl: '', imageThumbBase64: '' }))
                      }
                    >
                      Retirer
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-3 rounded-[6px] border border-[#E5E7EB] bg-[#F7F9FC] p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-semibold text-[#1A1F36]">
                Mise en avant &amp; Promo (vitrine /m/{slug})
              </p>
              <label className="flex items-center gap-1.5 text-[12px] font-medium text-[#1A1F36]">
                <input
                  type="checkbox"
                  checked={prodForm.isFeatured}
                  onChange={(e) => setProdForm((p) => ({ ...p, isFeatured: e.target.checked }))}
                />
                Mettre en avant (Carrousel)
              </label>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Badge promo (optionnel, max 24 car.)" htmlFor="p-badge">
                <Input
                  id="p-badge"
                  maxLength={24}
                  placeholder="Ex: -20%, Populaire"
                  value={prodForm.promoBadge}
                  onChange={(e) => setProdForm((p) => ({ ...p, promoBadge: e.target.value }))}
                  className="bg-white"
                />
              </FormField>
              <FormField
                label="Prix barre indicatif (optionnel)"
                htmlFor="p-orig-price"
              >
                <Input
                  id="p-orig-price"
                  type="number"
                  min={0}
                  placeholder="Ex: 4500"
                  value={prodForm.originalPrice}
                  onChange={(e) => setProdForm((p) => ({ ...p, originalPrice: e.target.value }))}
                  className="bg-white"
                />
                <p className="mt-1 text-[11px] text-[#697386]">
                  Affichage uniquement : seul le Prix de vente ci-dessus est facture.
                </p>
              </FormField>
            </div>
          </div>

          <div className="space-y-3 rounded-[6px] border border-[#E5E7EB] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[13px] font-semibold text-[#1A1F36]">
                  Options &amp; Variantes (optionnel)
                </p>
                <p className="text-[11px] text-[#697386]">
                  Ex : Accompagnement (Plantains, Riz), Sauce, Cuisson ou Suppls (+FCFA).
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={<Plus className="h-3.5 w-3.5" />}
                onClick={addOptionGroup}
              >
                Ajouter un groupe
              </Button>
            </div>

            {prodForm.options.length > 0 && (
              <div className="space-y-3">
                {prodForm.options.map((group, gIdx) => (
                  <div
                    key={group.id}
                    className="space-y-2.5 rounded-[6px] border border-[#E5E7EB] bg-[#F7F9FC] p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        placeholder="Nom du groupe (ex: Accompagnement)"
                        value={group.title}
                        onChange={(e) => updateOptionGroup(gIdx, { title: e.target.value })}
                        className="flex-1 bg-white"
                        required
                      />
                      <label className="flex items-center gap-1.5 text-[12px] text-[#444444]">
                        <input
                          type="checkbox"
                          checked={group.required}
                          onChange={(e) =>
                            updateOptionGroup(gIdx, { required: e.target.checked })
                          }
                        />
                        Obligatoire
                      </label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => removeOptionGroup(gIdx)}
                        className="text-[#B3063D] hover:bg-[#FDF2F8]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>

                    <div className="space-y-1.5">
                      {group.choices.map((choice, cIdx) => (
                        <div key={choice.id} className="flex items-center gap-2">
                          <Input
                            placeholder="Choix (ex: Alloco / Plantains)"
                            value={choice.label}
                            onChange={(e) =>
                              updateOptionChoice(gIdx, cIdx, { label: e.target.value })
                            }
                            className="flex-1 bg-white"
                            required
                          />
                          <div className="flex items-center gap-1">
                            <span className="text-[11px] text-[#697386]">+</span>
                            <Input
                              type="number"
                              min={0}
                              value={choice.priceDelta}
                              onChange={(e) =>
                                updateOptionChoice(gIdx, cIdx, {
                                  priceDelta: Number(e.target.value),
                                })
                              }
                              className="w-24 bg-white"
                            />
                            <span className="text-[11px] text-[#697386]">FCFA</span>
                          </div>
                          {group.choices.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeOptionChoice(gIdx, cIdx)}
                              className="rounded p-1 text-[#697386] hover:bg-white hover:text-[#B3063D]"
                              aria-label="Supprimer ce choix"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => addOptionChoice(gIdx)}
                      >
                        + Ajouter un choix
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-[13px] text-[#444444]">
            <input
              type="checkbox"
              checked={prodForm.isActive}
              onChange={(e) => setProdForm((p) => ({ ...p, isActive: e.target.checked }))}
            />
            Produit actif (visible dans le menu WhatsApp)
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setProdModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" size="sm" loading={prodSaving}>
              Enregistrer
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteCatTarget || deleteProdTarget)}
        title={deleteCatTarget ? 'Supprimer la categorie' : 'Supprimer le produit'}
        message={
          deleteCatTarget
            ? `Supprimer "${deleteCatTarget.name}" et tous ses produits associes ?`
            : `Supprimer "${deleteProdTarget?.name ?? ''}" ?`
        }
        confirmLabel="Supprimer"
        loading={deleting}
        onCancel={() => {
          setDeleteCatTarget(null)
          setDeleteProdTarget(null)
        }}
        onConfirm={handleDeleteConfirm}
      />
    </div>
  )
}
