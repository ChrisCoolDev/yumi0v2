import * as React from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Check, Copy, Plus, Trash2 } from 'lucide-react'
import {
  Badge,
  Button,
  DataTable,
  FormField,
  Input,
  Modal,
  NotificationBanner,
  Select,
  useToast,
  type DataTableColumn,
} from '@/components/ui'
import {
  createMerchantInvitationFn,
  listPlatformInvitationsFn,
  listPlatformMerchantsFn,
  revokeInvitationFn,
} from '@/server/platform.functions'

export const Route = createFileRoute('/admin/invitations')({
  loader: async () => {
    const [invitations, merchantData] = await Promise.all([
      listPlatformInvitationsFn(),
      listPlatformMerchantsFn(),
    ])
    return { invitations, merchants: merchantData.merchants }
  },
  component: AdminInvitationsPage,
})

type InvitationRow = Awaited<ReturnType<typeof listPlatformInvitationsFn>>[number]

function AdminInvitationsPage() {
  const { invitations, merchants } = Route.useLoaderData()
  const router = useRouter()
  const { showToast } = useToast()

  const [showModal, setShowModal] = React.useState(false)
  const [merchantId, setMerchantId] = React.useState(merchants[0]?.id ?? '')
  const [email, setEmail] = React.useState('')
  const [role, setRole] = React.useState<'owner' | 'manager'>('owner')
  const [submitting, setSubmitting] = React.useState(false)
  const [inviteUrl, setInviteUrl] = React.useState<string | null>(null)
  const [copied, setCopied] = React.useState(false)

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!merchantId) return
    setSubmitting(true)
    try {
      const res = await createMerchantInvitationFn({
        data: { merchantId, email, role },
      })
      setInviteUrl(res.inviteUrl)
      showToast('Invitation creee.')
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur creation.', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const handleRevoke = async (inv: InvitationRow) => {
    try {
      await revokeInvitationFn({ data: { invitationId: inv.id } })
      showToast('Invitation revoquee.')
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur revocation.', 'error')
    }
  }

  const columns: DataTableColumn<InvitationRow>[] = [
    {
      key: 'email',
      header: 'E-mail',
      render: (row) => <span className="font-medium text-[#1A1F36]">{row.email}</span>,
    },
    {
      key: 'merchant',
      header: 'Commerce',
      render: (row) => (
        <div>
          <span className="text-[#1A1F36]">{row.merchantName}</span>{' '}
          <code className="text-[11px] text-[#697386]">/{row.merchantSlug}</code>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      render: (row) => <Badge variant="neutral">{row.role}</Badge>,
    },
    {
      key: 'status',
      header: 'Statut',
      render: (row) => (
        <Badge
          variant={
            row.status === 'accepted'
              ? 'success'
              : row.status === 'pending'
                ? 'primary'
                : 'danger'
          }
        >
          {row.status === 'accepted'
            ? 'Acceptee'
            : row.status === 'pending'
              ? 'En attente'
              : 'Expiree'}
        </Badge>
      ),
    },
    {
      key: 'expiresAt',
      header: 'Expiration',
      render: (row) => (
        <span className="text-[12px] text-[#697386]">
          {new Date(row.expiresAt).toLocaleString('fr-FR')}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (row) =>
        row.status !== 'accepted' ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => handleRevoke(row)}
            className="text-[#B3063D] hover:bg-[#FDF2F8]"
            icon={<Trash2 className="h-3.5 w-3.5" />}
          >
            Revoquer
          </Button>
        ) : (
          <span className="text-[12px] text-[#697386]">Utilisee</span>
        ),
    },
  ]

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold tracking-tight text-[#1A1F36]">Invitations</h1>
          <p className="mt-0.5 text-[13px] text-[#697386]">
            Liens d&apos;acces uniques envoyes aux proprietaires de boutiques.
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          icon={<Plus className="h-3.5 w-3.5" />}
          disabled={merchants.length === 0}
          onClick={() => {
            setInviteUrl(null)
            setEmail('')
            setMerchantId(merchants[0]?.id ?? '')
            setShowModal(true)
          }}
        >
          Nouvelle invitation
        </Button>
      </div>

      <DataTable
        columns={columns}
        rows={invitations}
        rowKey={(row) => row.id}
        emptyTitle="Aucune invitation"
        emptyDescription="Generez un lien d'invitation depuis cette page ou depuis la liste des commercants."
      />

      <Modal
        open={showModal}
        title="Nouvelle invitation commercant"
        onClose={() => setShowModal(false)}
      >
        {inviteUrl ? (
          <div className="space-y-4">
            <NotificationBanner
              variant="info"
              description="Copiez et transmettez ce lien au commercant (valide 48h, usage unique)."
            />
            <div className="flex items-center gap-2">
              <Input readOnly value={inviteUrl} />
              <Button
                variant="secondary"
                icon={copied ? <Check className="h-4 w-4 text-[#05690D]" /> : <Copy className="h-4 w-4" />}
                onClick={async () => {
                  await navigator.clipboard.writeText(inviteUrl)
                  setCopied(true)
                  setTimeout(() => setCopied(false), 2000)
                }}
              >
                {copied ? 'Copie' : 'Copier'}
              </Button>
            </div>
            <div className="flex justify-end">
              <Button size="sm" onClick={() => setShowModal(false)}>
                Fermer
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreate} className="space-y-4">
            <FormField label="Commerce" htmlFor="inv-store" required>
              <Select
                id="inv-store"
                value={merchantId}
                onChange={(e) => setMerchantId(e.target.value)}
                required
              >
                {merchants.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} (/{m.slug})
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="E-mail" htmlFor="inv-mail" required>
              <Input
                id="inv-mail"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </FormField>
            <FormField label="Role" htmlFor="inv-r">
              <Select
                id="inv-r"
                value={role}
                onChange={(e) => setRole(e.target.value as 'owner' | 'manager')}
              >
                <option value="owner">Proprietaire (owner)</option>
                <option value="manager">Manager (manager)</option>
              </Select>
            </FormField>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" size="sm" onClick={() => setShowModal(false)}>
                Annuler
              </Button>
              <Button type="submit" size="sm" loading={submitting}>
                Generer le lien
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  )
}
