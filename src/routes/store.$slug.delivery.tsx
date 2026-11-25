import * as React from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Plus, Sparkles } from 'lucide-react'
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  FormField,
  Input,
  Modal,
  NotificationBanner,
  Select,
  Tabs,
  useToast,
  type DataTableColumn,
} from '@/components/ui'
import {
  deleteDriverFn,
  deleteZoneFn,
  getStoreDeliveryFn,
  saveDriverFn,
  saveZoneFn,
  seedStoreZonesFn,
} from '@/server/store.functions'

export const Route = createFileRoute('/store/$slug/delivery')({
  loader: async ({ params }) => {
    return await getStoreDeliveryFn({ data: { slug: params.slug } })
  },
  component: StoreDeliveryPage,
})

type DeliveryData = Awaited<ReturnType<typeof getStoreDeliveryFn>>
type ZoneRow = DeliveryData['zones'][number]
type DriverRow = DeliveryData['drivers'][number]

function StoreDeliveryPage() {
  const { slug } = Route.useParams()
  const { zones, drivers } = Route.useLoaderData()
  const router = useRouter()
  const { showToast } = useToast()

  const [tab, setTab] = React.useState<'zones' | 'drivers'>('zones')
  const [seeding, setSeeding] = React.useState(false)

  // Zone modal
  const [zoneModalOpen, setZoneModalOpen] = React.useState(false)
  const [zoneSaving, setZoneSaving] = React.useState(false)
  const [zoneForm, setZoneForm] = React.useState({
    id: undefined as string | undefined,
    quarter: 'Douala',
    name: '',
    price: 1000,
    isActive: true,
    sortOrder: 0,
  })

  // Driver modal
  const [driverModalOpen, setDriverModalOpen] = React.useState(false)
  const [driverSaving, setDriverSaving] = React.useState(false)
  const [driverForm, setDriverForm] = React.useState({
    id: undefined as string | undefined,
    name: '',
    phone: '',
    status: 'active' as 'active' | 'inactive',
  })

  // Delete dialog
  const [deleteZoneTarget, setDeleteZoneTarget] = React.useState<ZoneRow | null>(null)
  const [deleteDriverTarget, setDeleteDriverTarget] = React.useState<DriverRow | null>(null)
  const [deleting, setDeleting] = React.useState(false)

  const activeZonesCount = zones.filter((z) => z.isActive).length

  const handleSeedZones = async () => {
    setSeeding(true)
    try {
      await seedStoreZonesFn({ data: { slug } })
      showToast('Zones par defaut importees.')
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur import.', 'error')
    } finally {
      setSeeding(false)
    }
  }

  const openZoneModal = (z?: ZoneRow) => {
    if (z) {
      setZoneForm({
        id: z.id,
        quarter: z.quarter,
        name: z.name,
        price: z.price,
        isActive: z.isActive,
        sortOrder: z.sortOrder,
      })
    } else {
      setZoneForm({
        id: undefined,
        quarter: 'Douala',
        name: '',
        price: 1000,
        isActive: true,
        sortOrder: zones.length + 1,
      })
    }
    setZoneModalOpen(true)
  }

  const handleSaveZone = async (e: React.FormEvent) => {
    e.preventDefault()
    setZoneSaving(true)
    try {
      await saveZoneFn({ data: { slug, ...zoneForm, price: Number(zoneForm.price) } })
      setZoneModalOpen(false)
      showToast('Zone enregistree.')
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur zone.', 'error')
    } finally {
      setZoneSaving(false)
    }
  }

  const openDriverModal = (d?: DriverRow) => {
    if (d) {
      setDriverForm({
        id: d.id,
        name: d.name,
        phone: d.phone,
        status: d.status === 'inactive' ? 'inactive' : 'active',
      })
    } else {
      setDriverForm({ id: undefined, name: '', phone: '', status: 'active' })
    }
    setDriverModalOpen(true)
  }

  const handleSaveDriver = async (e: React.FormEvent) => {
    e.preventDefault()
    setDriverSaving(true)
    try {
      await saveDriverFn({ data: { slug, ...driverForm } })
      setDriverModalOpen(false)
      showToast('Livreur enregistre.')
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur livreur.', 'error')
    } finally {
      setDriverSaving(false)
    }
  }

  const handleConfirmDelete = async () => {
    setDeleting(true)
    try {
      if (deleteZoneTarget) {
        await deleteZoneFn({ data: { slug, zoneId: deleteZoneTarget.id } })
        setDeleteZoneTarget(null)
        showToast('Zone supprimee.')
      } else if (deleteDriverTarget) {
        await deleteDriverFn({ data: { slug, driverId: deleteDriverTarget.id } })
        setDeleteDriverTarget(null)
        showToast('Livreur supprime.')
      }
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur suppression.', 'error')
    } finally {
      setDeleting(false)
    }
  }

  const zoneColumns: DataTableColumn<ZoneRow>[] = [
    {
      key: 'quarter',
      header: 'Grand Quartier',
      render: (row) => <span className="font-medium text-[#1A1F36]">{row.quarter}</span>,
    },
    {
      key: 'name',
      header: 'Secteur / Repere',
      render: (row) => <span>{row.name}</span>,
    },
    {
      key: 'price',
      header: 'Tarif',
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
          <Button variant="ghost" size="sm" onClick={() => openZoneModal(row)}>
            Modifier
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setDeleteZoneTarget(row)}
            className="text-[#B3063D] hover:bg-[#FDF2F8]"
          >
            Supprimer
          </Button>
        </div>
      ),
    },
  ]

  const driverColumns: DataTableColumn<DriverRow>[] = [
    {
      key: 'name',
      header: 'Nom',
      render: (row) => <span className="font-medium text-[#1A1F36]">{row.name}</span>,
    },
    {
      key: 'phone',
      header: 'WhatsApp (E.164)',
      render: (row) => <code className="text-[12px] text-[#697386]">{row.phone}</code>,
    },
    {
      key: 'status',
      header: 'Statut',
      render: (row) => (
        <Badge variant={row.status === 'active' ? 'success' : 'neutral'}>
          {row.status === 'active' ? 'Actif' : 'Inactif'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button variant="ghost" size="sm" onClick={() => openDriverModal(row)}>
            Modifier
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setDeleteDriverTarget(row)}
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
          <h1 className="text-[24px] font-bold tracking-tight text-[#1A1F36]">
            Zones & Livreurs
          </h1>
          <p className="mt-0.5 text-[13px] text-[#697386]">
            Definissez vos tarifs de livraison par quartier et les numeros WhatsApp de vos livreurs.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {tab === 'zones' && zones.length === 0 && (
            <Button
              variant="secondary"
              size="sm"
              icon={<Sparkles className="h-3.5 w-3.5" />}
              loading={seeding}
              onClick={handleSeedZones}
            >
              Importer zones Douala par defaut
            </Button>
          )}
          <Button
            variant="primary"
            size="sm"
            icon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => (tab === 'zones' ? openZoneModal() : openDriverModal())}
          >
            {tab === 'zones' ? 'Ajouter un secteur' : 'Ajouter un livreur'}
          </Button>
        </div>
      </div>

      <Tabs
        activeId={tab}
        onChange={(id) => setTab(id as 'zones' | 'drivers')}
        items={[
          { id: 'zones', label: 'Zones de livraison', count: zones.length },
          { id: 'drivers', label: 'Livreurs', count: drivers.length },
        ]}
      />

      {tab === 'zones' && activeZonesCount > 10 && (
        <NotificationBanner
          variant="info"
          title="Pagination WhatsApp automatique :"
          description={`Vous avez ${activeZonesCount} zones actives. Meta limitant les listes interactives a 10 lignes par message, le bot les paginera automatiquement.`}
        />
      )}

      {tab === 'zones' ? (
        <DataTable
          columns={zoneColumns}
          rows={zones}
          rowKey={(row) => row.id}
          emptyTitle="Aucune zone configuree"
          emptyDescription="Ajoutez vos quartiers de livraison ou importez les zones Douala par defaut."
          emptyAction={
            <Button size="sm" loading={seeding} onClick={handleSeedZones}>
              Importer zones par defaut
            </Button>
          }
        />
      ) : (
        <DataTable
          columns={driverColumns}
          rows={drivers}
          rowKey={(row) => row.id}
          emptyTitle="Aucun livreur configure"
          emptyDescription="Ajoutez un livreur avec son numero WhatsApp pour qu'il puisse recevoir et mettre a jour les courses."
          emptyAction={
            <Button size="sm" onClick={() => openDriverModal()}>
              + Ajouter un livreur
            </Button>
          }
        />
      )}

      {/* Zone Modal */}
      <Modal
        open={zoneModalOpen}
        title={zoneForm.id ? 'Modifier le secteur' : 'Nouveau secteur de livraison'}
        onClose={() => setZoneModalOpen(false)}
      >
        <form onSubmit={handleSaveZone} className="space-y-4">
          <FormField label="Grand Quartier" htmlFor="z-q" required>
            <Input
              id="z-q"
              placeholder="Akwa, Bonamoussadi, Bastos..."
              value={zoneForm.quarter}
              onChange={(e) => setZoneForm((p) => ({ ...p, quarter: e.target.value }))}
              required
            />
          </FormField>
          <FormField label="Secteur / Repere" htmlFor="z-n" required>
            <Input
              id="z-n"
              placeholder="Ancien Dalip, Carrefour..."
              value={zoneForm.name}
              onChange={(e) => setZoneForm((p) => ({ ...p, name: e.target.value }))}
              required
            />
          </FormField>
          <FormField label="Frais de livraison (FCFA)" htmlFor="z-p" required>
            <Input
              id="z-p"
              type="number"
              min={0}
              value={zoneForm.price}
              onChange={(e) => setZoneForm((p) => ({ ...p, price: Number(e.target.value) }))}
              required
            />
          </FormField>
          <label className="flex items-center gap-2 text-[13px] text-[#444444]">
            <input
              type="checkbox"
              checked={zoneForm.isActive}
              onChange={(e) => setZoneForm((p) => ({ ...p, isActive: e.target.checked }))}
            />
            Secteur actif (disponible pour les clients)
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setZoneModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" size="sm" loading={zoneSaving}>
              Enregistrer
            </Button>
          </div>
        </form>
      </Modal>

      {/* Driver Modal */}
      <Modal
        open={driverModalOpen}
        title={driverForm.id ? 'Modifier le livreur' : 'Nouveau livreur'}
        onClose={() => setDriverModalOpen(false)}
      >
        <form onSubmit={handleSaveDriver} className="space-y-4">
          <FormField label="Nom" htmlFor="d-n" required>
            <Input
              id="d-n"
              placeholder="Paul"
              value={driverForm.name}
              onChange={(e) => setDriverForm((p) => ({ ...p, name: e.target.value }))}
              required
            />
          </FormField>
          <FormField
            label="Numero WhatsApp"
            htmlFor="d-p"
            helper="Format Cameroun accepte (ex: 650123456 ou +237650123456)."
            required
          >
            <Input
              id="d-p"
              placeholder="2376XXXXXXXX"
              value={driverForm.phone}
              onChange={(e) => setDriverForm((p) => ({ ...p, phone: e.target.value }))}
              required
            />
          </FormField>
          <FormField label="Statut" htmlFor="d-s">
            <Select
              id="d-s"
              value={driverForm.status}
              onChange={(e) =>
                setDriverForm((p) => ({ ...p, status: e.target.value as 'active' | 'inactive' }))
              }
            >
              <option value="active">Actif</option>
              <option value="inactive">Inactif</option>
            </Select>
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setDriverModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" size="sm" loading={driverSaving}>
              Enregistrer
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteZoneTarget || deleteDriverTarget)}
        title="Confirmer la suppression"
        message={
          deleteZoneTarget
            ? `Supprimer le secteur "${deleteZoneTarget.name}" ?`
            : `Supprimer le livreur "${deleteDriverTarget?.name ?? ''}" ?`
        }
        loading={deleting}
        onCancel={() => {
          setDeleteZoneTarget(null)
          setDeleteDriverTarget(null)
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}
