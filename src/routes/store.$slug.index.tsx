import * as React from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import {
  Badge,
  Button,
  DataTable,
  FilterPillBar,
  KpiFilterTabs,
  NotificationBanner,
  type DataTableColumn,
} from '@/components/ui'

export const Route = createFileRoute('/store/$slug/')({
  component: StoreHomePage,
})

type OrderPreviewRow = {
  orderNumber: string
  total: string
  status: 'paid' | 'preparing' | 'failed'
  paymentMethod: string
  customer: string
  createdAt: string
}

const emptyOrders: OrderPreviewRow[] = []

function StoreHomePage() {
  const { slug } = Route.useParams()
  const [activeTab, setActiveTab] = React.useState('all')
  const [methodFilter, setMethodFilter] = React.useState<string | null>(null)

  const columns: DataTableColumn<OrderPreviewRow>[] = [
    {
      key: 'total',
      header: 'Montant',
      render: (row) => <span className="font-semibold text-[#1A1F36]">{row.total}</span>,
    },
    {
      key: 'status',
      header: 'Statut',
      render: (row) => (
        <Badge
          variant={
            row.status === 'paid'
              ? 'success'
              : row.status === 'preparing'
                ? 'warning'
                : 'danger'
          }
        >
          {row.status}
        </Badge>
      ),
    },
    {
      key: 'paymentMethod',
      header: 'Paiement',
      render: (row) => <span>{row.paymentMethod}</span>,
    },
    {
      key: 'customer',
      header: 'Client',
      render: (row) => <span>{row.customer}</span>,
    },
    {
      key: 'createdAt',
      header: 'Date',
      render: (row) => <span className="text-[#697386]">{row.createdAt}</span>,
    },
  ]

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold tracking-tight text-[#1A1F36]">
            Tableau de bord — {slug}
          </h1>
          <p className="mt-0.5 text-[13px] text-[#697386]">
            Suivez vos commandes WhatsApp, encaissements Mobile Money et livraisons.
          </p>
        </div>
        <Button variant="primary" size="sm" icon={<ArrowRight className="h-3.5 w-3.5" />} disabled>
          Configurer NotchPay
        </Button>
      </div>

      <NotificationBanner
        variant="warning"
        title="Configuration requise :"
        description="Les modules Onboarding NotchPay, Catalogue, Zones et Commandes temps reel seront connectes en Phases 3 et 6."
      />

      <KpiFilterTabs
        activeId={activeTab}
        onChange={setActiveTab}
        items={[
          { id: 'all', label: 'Toutes', value: 0 },
          { id: 'preparing', label: 'En preparation', value: 0 },
          { id: 'en_route', label: 'En livraison', value: 0 },
          { id: 'delivered', label: 'Livrees', value: 0 },
          { id: 'failed', label: 'Echouees', value: 0 },
        ]}
      />

      <FilterPillBar
        filters={[
          { id: 'date', label: 'Date' },
          {
            id: 'method',
            label: 'Moyen de paiement',
            activeValue: methodFilter,
            onClick: () => setMethodFilter(methodFilter ? null : 'MTN MoMo'),
            onClear: () => setMethodFilter(null),
          },
          { id: 'status', label: 'Statut' },
        ]}
      />

      <DataTable
        columns={columns}
        rows={emptyOrders}
        rowKey={(row) => row.orderNumber}
        emptyTitle="Aucune commande pour le moment"
        emptyDescription="Les commandes recues via WhatsApp apparaitront ici en temps reel."
      />
    </div>
  )
}
