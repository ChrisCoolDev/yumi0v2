import * as React from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { Check, Copy, ExternalLink, MailPlus, Plus, RefreshCw, Trash2 } from 'lucide-react'
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  FilterPillBar,
  FormField,
  Input,
  KpiFilterTabs,
  Modal,
  NotificationBanner,
  Select,
  Textarea,
  useToast,
  type DataTableColumn,
} from '@/components/ui'
import {
  createMerchantInvitationFn,
  createPlatformMerchantFn,
  deletePlatformMerchantFn,
  listPlatformMerchantsFn,
  updatePlatformMerchantStatusFn,
} from '@/server/platform.functions'

export const Route = createFileRoute('/admin/')({
  loader: async () => {
    return await listPlatformMerchantsFn()
  },
  component: AdminMerchantsPage,
})

type MerchantItem = Awaited<ReturnType<typeof listPlatformMerchantsFn>>['merchants'][number]

function AdminMerchantsPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const { showToast } = useToast()

  const [statusTab, setStatusTab] = React.useState('all')
  const [waFilter, setWaFilter] = React.useState<'all' | 'ok' | 'missing'>('all')
  const [npFilter, setNpFilter] = React.useState<'all' | 'ok' | 'missing'>('all')
  const [refreshing, setRefreshing] = React.useState(false)

  // Create Merchant Modal
  const [showCreateModal, setShowCreateModal] = React.useState(false)
  const [creating, setCreating] = React.useState(false)
  const [createForm, setCreateForm] = React.useState({
    slug: '',
    name: '',
    description: '',
    ownerPhone: '',
    language: 'fr' as 'fr' | 'en',
    phoneNumberId: '',
    accessToken: '',
    seedDefaults: true,
  })

  // Invite Modal
  const [inviteTarget, setInviteTarget] = React.useState<MerchantItem | null>(null)
  const [inviteEmail, setInviteEmail] = React.useState('')
  const [inviteRole, setInviteRole] = React.useState<'owner' | 'manager'>('owner')
  const [inviting, setInviting] = React.useState(false)
  const [generatedInviteUrl, setGeneratedInviteUrl] = React.useState<string | null>(null)
  const [copiedUrl, setCopiedUrl] = React.useState(false)

  // Delete Confirm
  const [deleteTarget, setDeleteTarget] = React.useState<MerchantItem | null>(null)
  const [deleting, setDeleting] = React.useState(false)

  const refreshData = async () => {
    setRefreshing(true)
    try {
      await router.invalidate()
    } finally {
      setRefreshing(false)
    }
  }

  const filteredMerchants = React.useMemo(() => {
    return data.merchants.filter((m) => {
      if (statusTab !== 'all' && m.status !== statusTab) return false
      if (waFilter === 'ok' && !m.whatsappConfigured) return false
      if (waFilter === 'missing' && m.whatsappConfigured) return false
      if (npFilter === 'ok' && !m.notchpayConfigured) return false
      if (npFilter === 'missing' && m.notchpayConfigured) return false
      return true
    })
  }, [data.merchants, statusTab, waFilter, npFilter])

  const handleCreateMerchant = async (e: React.FormEvent) => {
    e.preventDefault()
    setCreating(true)
    try {
      await createPlatformMerchantFn({ data: createForm })
      showToast('Commerce cree avec succes.')
      setShowCreateModal(false)
      setCreateForm({
        slug: '',
        name: '',
        description: '',
        ownerPhone: '',
        language: 'fr',
        phoneNumberId: '',
        accessToken: '',
        seedDefaults: true,
      })
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur lors de la creation.', 'error')
    } finally {
      setCreating(false)
    }
  }

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!inviteTarget) return
    setInviting(true)
    try {
      const res = await createMerchantInvitationFn({
        data: {
          merchantId: inviteTarget.id,
          email: inviteEmail,
          role: inviteRole,
        },
      })
      setGeneratedInviteUrl(res.inviteUrl)
      showToast("Lien d'invitation genere.")
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Erreur lors de l'invitation.", 'error')
    } finally {
      setInviting(false)
    }
  }

  const handleToggleStatus = async (merchant: MerchantItem) => {
    const nextStatus = merchant.status === 'suspended' ? 'active' : 'suspended'
    try {
      await updatePlatformMerchantStatusFn({
        data: { merchantId: merchant.id, status: nextStatus },
      })
      showToast(`Statut mis a jour : ${nextStatus}`)
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur statut.', 'error')
    }
  }

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await deletePlatformMerchantFn({ data: { merchantId: deleteTarget.id } })
      showToast(`Commerce "${deleteTarget.name}" supprime.`)
      setDeleteTarget(null)
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur lors de la suppression.', 'error')
    } finally {
      setDeleting(false)
    }
  }

  const copyInviteUrl = async () => {
    if (!generatedInviteUrl) return
    await navigator.clipboard.writeText(generatedInviteUrl)
    setCopiedUrl(true)
    setTimeout(() => setCopiedUrl(false), 2000)
  }

  const columns: DataTableColumn<MerchantItem>[] = [
    {
      key: 'name',
      header: 'Commerce',
      render: (row) => (
        <div>
          <div className="font-medium text-[#1A1F36]">{row.name}</div>
          <div className="text-[12px] text-[#697386]">/{row.slug}</div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Statut',
      render: (row) => (
        <Badge
          variant={
            row.status === 'active'
              ? 'success'
              : row.status === 'onboarding'
                ? 'warning'
                : 'danger'
          }
        >
          {row.status === 'active'
            ? 'Actif'
            : row.status === 'onboarding'
              ? 'Onboarding'
              : 'Suspendu'}
        </Badge>
      ),
    },
    {
      key: 'whatsapp',
      header: 'WhatsApp',
      render: (row) =>
        row.whatsappConfigured ? (
          <Badge variant="success">Connecte</Badge>
        ) : (
          <Badge variant="neutral">Manquant</Badge>
        ),
    },
    {
      key: 'notchpay',
      header: 'NotchPay',
      render: (row) =>
        row.notchpayConfigured ? (
          <Badge variant={row.notchpaySandbox ? 'warning' : 'primary'}>
            {row.notchpaySandbox ? 'Sandbox' : 'Live'}
          </Badge>
        ) : (
          <Badge variant="neutral">Manquant</Badge>
        ),
    },
    {
      key: 'metrics',
      header: 'Catalogue / Cmds',
      render: (row) => (
        <span className="text-[12px] text-[#697386] tabular-nums">
          {row.productsCount} prod. · {row.driversCount} liv. · {row.ordersCount} cmd.
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          <Link to="/store/$slug" params={{ slug: row.slug }}>
            <Button variant="secondary" size="sm" icon={<ExternalLink className="h-3 w-3" />}>
              Ouvrir
            </Button>
          </Link>
          <Button
            variant="secondary"
            size="sm"
            icon={<MailPlus className="h-3 w-3" />}
            onClick={() => {
              setInviteTarget(row)
              setInviteEmail('')
              setGeneratedInviteUrl(null)
              setCopiedUrl(false)
            }}
          >
            Inviter
          </Button>
          <Button variant="ghost" size="sm" onClick={() => handleToggleStatus(row)}>
            {row.status === 'suspended' ? 'Reactiver' : 'Suspendre'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setDeleteTarget(row)}
            className="text-[#B3063D] hover:bg-[#FDF2F8] hover:text-[#B3063D]"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold tracking-tight text-[#1A1F36]">Commercants</h1>
          <p className="mt-0.5 text-[13px] text-[#697386]">
            Creez vos boutiques WhatsApp et generez leurs liens d&apos;invitation securises.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon={<RefreshCw className="h-3.5 w-3.5" />}
            loading={refreshing}
            onClick={refreshData}
          >
            Actualiser
          </Button>
          <Button
            variant="primary"
            size="sm"
            icon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => setShowCreateModal(true)}
          >
            Nouveau commercant
          </Button>
        </div>
      </div>

      <KpiFilterTabs
        activeId={statusTab}
        onChange={setStatusTab}
        items={[
          { id: 'all', label: 'Tous', value: data.stats.total },
          { id: 'active', label: 'Actifs', value: data.stats.active },
          { id: 'onboarding', label: 'Onboarding', value: data.stats.onboarding },
          { id: 'suspended', label: 'Suspendus', value: data.stats.suspended },
        ]}
      />

      <FilterPillBar
        filters={[
          {
            id: 'whatsapp',
            label: 'WhatsApp',
            activeValue: waFilter === 'all' ? null : waFilter === 'ok' ? 'Connecte' : 'Manquant',
            onClick: () =>
              setWaFilter(waFilter === 'all' ? 'ok' : waFilter === 'ok' ? 'missing' : 'all'),
            onClear: () => setWaFilter('all'),
          },
          {
            id: 'notchpay',
            label: 'NotchPay',
            activeValue: npFilter === 'all' ? null : npFilter === 'ok' ? 'Configure' : 'Manquant',
            onClick: () =>
              setNpFilter(npFilter === 'all' ? 'ok' : npFilter === 'ok' ? 'missing' : 'all'),
            onClear: () => setNpFilter('all'),
          },
        ]}
      />

      <DataTable
        columns={columns}
        rows={filteredMerchants}
        rowKey={(row) => row.id}
        emptyTitle="Aucun commercant trouve"
        emptyDescription="Creez votre premier commercant pour lui envoyer un acces connecte a son store."
        emptyAction={
          <Button
            variant="primary"
            size="sm"
            icon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => setShowCreateModal(true)}
          >
            Ajouter un commercant
          </Button>
        }
      />

      {/* Create Merchant Modal */}
      <Modal
        open={showCreateModal}
        title="Nouveau commercant"
        description="Configurez le tenant et optionnellement ses identifiants Meta Cloud API."
        onClose={() => setShowCreateModal(false)}
      >
        <form id="create-merchant-form" onSubmit={handleCreateMerchant} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Nom commercial" htmlFor="m-name" required>
              <Input
                id="m-name"
                placeholder="Resto Akwa"
                value={createForm.name}
                onChange={(e) => {
                  const name = e.target.value
                  const autoSlug = name
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, '-')
                    .replace(/^-|-$/g, '')
                  setCreateForm((prev) => ({
                    ...prev,
                    name,
                    slug: prev.slug || autoSlug,
                  }))
                }}
                required
              />
            </FormField>
            <FormField label="Slug unique" htmlFor="m-slug" required>
              <Input
                id="m-slug"
                placeholder="resto-akwa"
                value={createForm.slug}
                onChange={(e) => setCreateForm((p) => ({ ...p, slug: e.target.value }))}
                required
              />
            </FormField>
          </div>

          <FormField
            label="Description pour l'IA"
            htmlFor="m-desc"
            helper="Aide l'assistant IA a situer la specialite du commerce."
          >
            <Textarea
              id="m-desc"
              placeholder="Ex: Restaurant camerounais proposant grillades, ndole et plats locaux."
              value={createForm.description}
              onChange={(e) => setCreateForm((p) => ({ ...p, description: e.target.value }))}
            />
          </FormField>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="WhatsApp proprietaire" htmlFor="m-phone">
              <Input
                id="m-phone"
                placeholder="2376XXXXXXXX"
                value={createForm.ownerPhone}
                onChange={(e) => setCreateForm((p) => ({ ...p, ownerPhone: e.target.value }))}
              />
            </FormField>
            <FormField label="Langue par defaut" htmlFor="m-lang">
              <Select
                id="m-lang"
                value={createForm.language}
                onChange={(e) =>
                  setCreateForm((p) => ({ ...p, language: e.target.value as 'fr' | 'en' }))
                }
              >
                <option value="fr">Francais (fr)</option>
                <option value="en">English (en)</option>
              </Select>
            </FormField>
          </div>

          <div className="rounded-[6px] border border-[#E5E7EB] bg-[#F7F9FC] p-3.5 space-y-3">
            <p className="text-[12px] font-semibold text-[#1A1F36]">
              WhatsApp Cloud API (optionnel maintenant)
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Phone Number ID" htmlFor="m-pnid">
                <Input
                  id="m-pnid"
                  placeholder="123456789012345"
                  value={createForm.phoneNumberId}
                  onChange={(e) => setCreateForm((p) => ({ ...p, phoneNumberId: e.target.value }))}
                />
              </FormField>
              <FormField label="Access Token Meta" htmlFor="m-token">
                <Input
                  id="m-token"
                  type="password"
                  placeholder="EAAG..."
                  value={createForm.accessToken}
                  onChange={(e) => setCreateForm((p) => ({ ...p, accessToken: e.target.value }))}
                />
              </FormField>
            </div>
          </div>

          <label className="flex items-center gap-2 text-[13px] text-[#444444]">
            <input
              type="checkbox"
              checked={createForm.seedDefaults}
              onChange={(e) => setCreateForm((p) => ({ ...p, seedDefaults: e.target.checked }))}
              className="rounded border-[#E5E7EB]"
            />
            Pre-remplir avec le catalogue et les zones de livraison par defaut
          </label>
        </form>
        <div className="mt-5 flex justify-end gap-2 border-t border-[#E5E7EB] pt-4">
          <Button variant="secondary" size="sm" onClick={() => setShowCreateModal(false)}>
            Annuler
          </Button>
          <Button type="submit" form="create-merchant-form" size="sm" loading={creating}>
            Creer le commerce
          </Button>
        </div>
      </Modal>

      {/* Invite Merchant Modal */}
      <Modal
        open={Boolean(inviteTarget)}
        title={`Inviter un gerant — ${inviteTarget?.name ?? ''}`}
        description="Generez un lien securise a usage unique (valide 48h) pour que le commercant configure son store et NotchPay."
        onClose={() => setInviteTarget(null)}
      >
        {generatedInviteUrl ? (
          <div className="space-y-4">
            <NotificationBanner
              variant="info"
              title="Lien pret :"
              description="Partagez ce lien avec le commercant. Il expire apres 48h ou des sa premiere utilisation."
            />
            <div className="flex items-center gap-2">
              <Input readOnly value={generatedInviteUrl} />
              <Button
                variant="secondary"
                size="md"
                icon={copiedUrl ? <Check className="h-4 w-4 text-[#05690D]" /> : <Copy className="h-4 w-4" />}
                onClick={copyInviteUrl}
              >
                {copiedUrl ? 'Copie' : 'Copier'}
              </Button>
            </div>
            <div className="flex justify-end pt-2">
              <Button size="sm" onClick={() => setInviteTarget(null)}>
                Terminer
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleInviteSubmit} className="space-y-4">
            <FormField label="E-mail du commercant" htmlFor="inv-email" required>
              <Input
                id="inv-email"
                type="email"
                placeholder="patron@resto-akwa.cm"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                required
              />
            </FormField>
            <FormField label="Role" htmlFor="inv-role">
              <Select
                id="inv-role"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as 'owner' | 'manager')}
              >
                <option value="owner">Proprietaire (acces complet + NotchPay)</option>
                <option value="manager">Manager (catalogue, zones, commandes)</option>
              </Select>
            </FormField>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" size="sm" onClick={() => setInviteTarget(null)}>
                Annuler
              </Button>
              <Button type="submit" size="sm" loading={inviting}>
                Generer le lien
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Supprimer le commercant"
        message={`Voulez-vous vraiment supprimer "${deleteTarget?.name ?? ''}" ? Toutes ses donnees (catalogue, zones, commandes) seront perdues.`}
        confirmLabel="Supprimer"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeleteConfirm}
      />
    </div>
  )
}
