import * as React from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { Plus, RefreshCw } from 'lucide-react'
import {
  Badge,
  Button,
  DataTable,
  FilterPillBar,
  KpiFilterTabs,
  NotificationBanner,
  type DataTableColumn,
} from '@/components/ui'

export const Route = createFileRoute('/admin/')({
  component: AdminOverviewPage,
})

type MerchantPreviewRow = {
  slug: string
  name: string
  ownerPhone: string
  status: 'active' | 'onboarding' | 'suspended'
  paymentMode: 'sandbox' | 'live'
}

const previewRows: MerchantPreviewRow[] = []

function AdminOverviewPage() {
  const [activeTab, setActiveTab] = React.useState('all')
  const [statusFilter, setStatusFilter] = React.useState<string | null>(null)

  const columns: DataTableColumn<MerchantPreviewRow>[] = [
    {
      key: 'name',
      header: 'Commerce',
      render: (row) => <span className="font-medium text-[#1A1F36]">{row.name}</span>,
    },
    {
      key: 'slug',
      header: 'Slug',
      render: (row) => <code className="text-[12px] text-[#697386]">{row.slug}</code>,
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
          {row.status}
        </Badge>
      ),
    },
    {
      key: 'paymentMode',
      header: 'NotchPay',
      render: (row) => (
        <Badge variant={row.paymentMode === 'live' ? 'primary' : 'neutral'}>
          {row.paymentMode}
        </Badge>
      ),
    },
  ]

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold tracking-tight text-[#1A1F36]">Commercants</h1>
          <p className="mt-0.5 text-[13px] text-[#697386]">
            Gerez vos tenants WhatsApp, leurs invitations et leurs webhooks.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} disabled>
            Actualiser
          </Button>
          <Button variant="primary" size="sm" icon={<Plus className="h-3.5 w-3.5" />} disabled>
            Nouveau commercant
          </Button>
        </div>
      </div>

      <NotificationBanner
        variant="info"
        title="Phase 2 — Shell Plateforme pret :"
        description="Les actions CRUD Commercants, l'envoi de liens d'invitation et les logs webhooks seront branches en Phase 3."
      />

      <KpiFilterTabs
        activeId={activeTab}
        onChange={setActiveTab}
        items={[
          { id: 'all', label: 'Tous', value: 0 },
          { id: 'active', label: 'Actifs', value: 0 },
          { id: 'onboarding', label: 'Onboarding', value: 0 },
          { id: 'suspended', label: 'Suspendus', value: 0 },
        ]}
      />

      <FilterPillBar
        filters={[
          {
            id: 'status',
            label: 'Statut',
            activeValue: statusFilter,
            onClick: () => setStatusFilter(statusFilter ? null : 'Actif'),
            onClear: () => setStatusFilter(null),
          },
          { id: 'notchpay', label: 'NotchPay' },
          { id: 'whatsapp', label: 'WhatsApp' },
        ]}
      />

      <DataTable
        columns={columns}
        rows={previewRows}
        rowKey={(row) => row.slug}
        emptyTitle="Aucun commercant enregistre"
        emptyDescription="Des que la Phase 3 sera active, vous pourrez creer un commercant et generer son lien d'invitation securise ici."
      />
    </div>
  )
}
