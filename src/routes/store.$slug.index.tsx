import * as React from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight, BookOpen, CreditCard, MapPin, MessageSquare } from 'lucide-react'
import {
  Badge,
  Button,
  DataTable,
  KpiFilterTabs,
  NotificationBanner,
  type DataTableColumn,
} from '@/components/ui'
import { getStoreOverviewFn } from '@/server/store.functions'

export const Route = createFileRoute('/store/$slug/')({
  loader: async ({ params }) => {
    return await getStoreOverviewFn({ data: { slug: params.slug } })
  },
  component: StoreHomePage,
})

type RecentOrder = Awaited<ReturnType<typeof getStoreOverviewFn>>['recentOrders'][number]

function StoreHomePage() {
  const { slug } = Route.useParams()
  const data = Route.useLoaderData()
  const [activeTab, setActiveTab] = React.useState('all')

  const { merchant, counts, readiness, recentOrders } = data
  const missingSetup =
    !readiness.hasNotchPay || !readiness.hasCatalog || !readiness.hasZones || !readiness.hasDrivers

  const filteredOrders = React.useMemo(() => {
    if (activeTab === 'all') return recentOrders
    if (activeTab === 'paid') {
      return recentOrders.filter((o) =>
        ['paid', 'ready', 'delivering', 'delivered'].includes(o.status),
      )
    }
    if (activeTab === 'awaiting') return recentOrders.filter((o) => o.status === 'awaiting_payment')
    if (activeTab === 'cod') {
      return recentOrders.filter(
        (o) => o.status === 'confirmed' || o.status === 'cash_on_delivery',
      )
    }
    if (activeTab === 'failed') {
      return recentOrders.filter((o) =>
        ['payment_failed', 'cancelled'].includes(o.status),
      )
    }
    return recentOrders
  }, [recentOrders, activeTab])

  const columns: DataTableColumn<RecentOrder>[] = [
    {
      key: 'orderNumber',
      header: 'Commande',
      render: (row) => (
        <div className="flex items-center gap-2">
          <span className="font-medium text-[#1A1F36]">{row.orderNumber}</span>
          {row.isTest && <Badge variant="warning">Test</Badge>}
        </div>
      ),
    },
    {
      key: 'total',
      header: 'Montant',
      render: (row) => (
        <span className="font-semibold text-[#1A1F36] tabular-nums">
          {row.total.toLocaleString('fr-FR')} {merchant.currency}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Statut',
      render: (row) => (
        <Badge
          variant={
            ['paid', 'delivered', 'confirmed', 'ready', 'delivering', 'cash_on_delivery'].includes(
              row.status,
            )
              ? 'success'
              : row.status === 'payment_failed' || row.status === 'cancelled'
                ? 'danger'
                : 'warning'
          }
        >
          {row.status}
        </Badge>
      ),
    },
    {
      key: 'paymentMethod',
      header: 'Paiement',
      render: (row) => <span>{row.paymentMethod ?? '-'}</span>,
    },
    {
      key: 'customer',
      header: 'Client',
      render: (row) => (
        <span>
          {row.customerName ?? row.customerPhone}
        </span>
      ),
    },
    {
      key: 'createdAt',
      header: 'Date',
      render: (row) => (
        <span className="text-[#697386]">
          {new Date(row.createdAt).toLocaleString('fr-FR')}
        </span>
      ),
    },
  ]

  const checklist = [
    {
      label: 'WhatsApp Cloud API',
      ok: readiness.hasWhatsApp,
      detail: readiness.hasWhatsApp ? 'Numero connecte' : 'Identifiants Meta requis',
      to: '/store/$slug/settings' as const,
      icon: MessageSquare,
    },
    {
      label: 'Paiements NotchPay',
      ok: readiness.hasNotchPay,
      detail: readiness.hasNotchPay
        ? data.payment.sandbox
          ? 'Mode Sandbox'
          : 'Mode Live'
        : 'Cles NotchPay requises',
      to: '/store/$slug/onboarding' as const,
      icon: CreditCard,
    },
    {
      label: 'Catalogue produits',
      ok: readiness.hasCatalog,
      detail: `${counts.products} produit(s)`,
      to: '/store/$slug/catalog' as const,
      icon: BookOpen,
    },
    {
      label: 'Zones & Livreurs',
      ok: readiness.hasZones && readiness.hasDrivers,
      detail: `${counts.zones} zone(s) · ${counts.drivers} livreur(s)`,
      to: '/store/$slug/delivery' as const,
      icon: MapPin,
    },
  ]

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-[24px] font-bold tracking-tight text-[#1A1F36]">
              {merchant.name}
            </h1>
            <Badge variant={merchant.status === 'active' ? 'success' : 'warning'}>
              {merchant.status === 'active' ? 'Actif' : 'Onboarding'}
            </Badge>
          </div>
          <p className="mt-0.5 text-[13px] text-[#697386]">
            Tableau de bord du commerce — pilotez votre catalogue, vos zones et vos encaissements.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link to="/store/$slug/orders" params={{ slug }}>
            <Button variant="secondary" size="sm">
              Voir les commandes
            </Button>
          </Link>
          <Link to="/store/$slug/onboarding" params={{ slug }}>
            <Button variant="primary" size="sm" icon={<ArrowRight className="h-3.5 w-3.5" />}>
              {readiness.hasNotchPay ? 'Verification onboarding' : 'Finaliser configuration'}
            </Button>
          </Link>
        </div>
      </div>

      {missingSetup && (
        <NotificationBanner
          variant="warning"
          title="Configuration incomplete :"
          description="Terminez l'assistant d'onboarding (NotchPay, catalogue, zones et livreur) pour recevoir vos commandes WhatsApp."
          action={
            <Link to="/store/$slug/onboarding" params={{ slug }}>
              <Button variant="secondary" size="sm">
                Ouvrir l&apos;onboarding
              </Button>
            </Link>
          }
        />
      )}

      {/* Store Readiness Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {checklist.map((item) => {
          const Icon = item.icon
          return (
            <Link
              key={item.label}
              to={item.to}
              params={{ slug }}
              className="flex items-start justify-between rounded-[6px] border border-[#E5E7EB] bg-white p-4 transition-colors hover:border-[#CBD5E1] hover:bg-[#F7F9FC]"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Icon className="h-4 w-4 text-[#635BFF]" />
                  <span className="text-[13px] font-semibold text-[#1A1F36]">{item.label}</span>
                </div>
                <p className="text-[12px] text-[#697386]">{item.detail}</p>
              </div>
              <Badge variant={item.ok ? 'success' : 'warning'}>{item.ok ? 'OK' : 'A faire'}</Badge>
            </Link>
          )
        })}
      </div>

      <KpiFilterTabs
        activeId={activeTab}
        onChange={setActiveTab}
        items={[
          { id: 'all', label: 'Toutes', value: counts.orders.all },
          { id: 'paid', label: 'Payees', value: counts.orders.paid },
          { id: 'awaiting', label: 'En attente', value: counts.orders.awaitingPayment },
          { id: 'cod', label: 'Cash', value: counts.orders.cashOnDelivery },
          { id: 'failed', label: 'Echouees', value: counts.orders.failed },
        ]}
      />

      <DataTable
        columns={columns}
        rows={filteredOrders}
        rowKey={(row) => row.id}
        emptyTitle="Aucune commande recente"
        emptyDescription="Les commandes WhatsApp (Phase 5 & 6) apparaitront automatiquement dans ce tableau."
      />
    </div>
  )
}
