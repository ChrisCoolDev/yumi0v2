import * as React from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Edit3, Plus, Sparkles, Trash2 } from 'lucide-react'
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
  const [catForm, setCatForm] = React.useState({
    id: undefined as string | undefined,
    name: '',
    nameEn: '',
    sortOrder: 0,
  })

  // Product modal
  const [prodModalOpen, setProdModalOpen] = React.useState(false)
  const [prodSaving, setProdSaving] = React.useState(false)
  const [prodForm, setProdForm] = React.useState({
    id: undefined as string | undefined,
    categoryId: '',
    productNumber: '' as string | number,
    name: '',
    nameEn: '',
    description: '',
    price: 0,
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
      setCatForm({ id: cat.id, name: cat.name, nameEn: cat.nameEn, sortOrder: cat.sortOrder })
    } else {
      setCatForm({ id: undefined, name: '', nameEn: '', sortOrder: categories.length + 1 })
    }
    setCatModalOpen(true)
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
        isActive: true,
        sortOrder: activeCategory.products.length + 1,
      })
    }
    setProdModalOpen(true)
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
        <div>
          <div className="font-medium text-[#1A1F36]">{row.name}</div>
          {row.nameEn && <div className="text-[11px] text-[#697386]">{row.nameEn}</div>}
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
      >
        <form onSubmit={handleSaveProduct} className="space-y-4">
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
