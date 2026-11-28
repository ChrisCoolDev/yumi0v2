import * as React from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { CheckCircle2, Download, Search, Truck, XCircle } from 'lucide-react'
import {
  Badge,
  Button,
  DataTable,
  FilterPillBar,
  Input,
  KpiFilterTabs,
  Select,
  SlideOverDrawer,
  useToast,
  type BadgeVariant,
  type DataTableColumn,
} from '@/components/ui'
import { formatItemModifiersText } from '@/lib/product-options'
import {
  assignStoreOrderDriverFn,
  cancelStoreOrderFn,
  getStoreOrdersFn,
  markStoreOrderDeliveredFn,
  markStoreOrderReadyFn,
} from '@/server/store.functions'

export const Route = createFileRoute('/store/$slug/orders')({
  loader: async ({ params }) => {
    return await getStoreOrdersFn({ data: { slug: params.slug } })
  },
  component: StoreOrdersPage,
})

type StoreOrderRow = Awaited<ReturnType<typeof getStoreOrdersFn>>['orders'][number]

function orderStatusBadge(status: string): { label: string; variant: BadgeVariant } {
  switch (status) {
    case 'paid':
      return { label: 'Payée', variant: 'success' }
    case 'delivered':
      return { label: 'Livrée', variant: 'success' }
    case 'confirmed':
      return { label: 'Confirmée (Cash)', variant: 'primary' }
    case 'ready':
      return { label: 'Prête', variant: 'primary' }
    case 'delivering':
      return { label: 'En livraison', variant: 'primary' }
    case 'awaiting_payment':
      return { label: 'Attente paiement', variant: 'warning' }
    case 'payment_failed':
      return { label: 'Paiement échoué', variant: 'danger' }
    case 'cancelled':
      return { label: 'Annulée', variant: 'danger' }
    default:
      return { label: status, variant: 'neutral' }
  }
}

function paymentMethodLabel(method: string): string {
  if (method === 'mtn') return 'MTN MoMo'
  if (method === 'orange') return 'Orange Money'
  if (method === 'cash') return 'Cash'
  return method
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const s = String(value ?? '')
  if (/[",\n\r]/.test(s)) {
    return `"${s.replaceAll('"', '""')}"`
  }
  return s
}

function StoreOrdersPage() {
  const { slug } = Route.useParams()
  const { merchant, drivers, kpi, orders } = Route.useLoaderData()
  const router = useRouter()
  const { showToast } = useToast()

  const [kpiTab, setKpiTab] = React.useState('all')
  const [methodFilter, setMethodFilter] = React.useState<'mtn' | 'orange' | 'cash' | null>(null)
  const [modeFilter, setModeFilter] = React.useState<'delivery' | 'pickup' | null>(null)
  const [envFilter, setEnvFilter] = React.useState<'live' | 'test' | null>(null)
  const [search, setSearch] = React.useState('')

  const [selectedOrderId, setSelectedOrderId] = React.useState<string | null>(null)
  const [selectedDriverId, setSelectedDriverId] = React.useState('')
  const [busyAction, setBusyAction] = React.useState<string | null>(null)

  const selectedOrder = React.useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? null,
    [orders, selectedOrderId],
  )

  React.useEffect(() => {
    if (selectedOrder && drivers.length > 0) {
      const matched = drivers.find((d) => d.phone === selectedOrder.delivery?.driverPhone)
      setSelectedDriverId(matched?.id ?? drivers[0]?.id ?? '')
    }
  }, [selectedOrder, drivers])

  const filteredOrders = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return orders.filter((o) => {
      if (kpiTab === 'paid' && !(o.status === 'paid' || Boolean(o.paidAt))) return false
      if (kpiTab === 'awaiting' && o.status !== 'awaiting_payment') return false
      if (kpiTab === 'cash' && !(o.paymentMethod === 'cash' && o.status !== 'cancelled')) {
        return false
      }
      if (
        kpiTab === 'fulfillment' &&
        !['ready', 'delivering', 'delivered'].includes(o.status)
      ) {
        return false
      }
      if (kpiTab === 'failed' && !['payment_failed', 'cancelled'].includes(o.status)) {
        return false
      }

      if (methodFilter && o.paymentMethod !== methodFilter) return false
      if (modeFilter && o.collectionMode !== modeFilter) return false
      if (envFilter === 'live' && o.isTest) return false
      if (envFilter === 'test' && !o.isTest) return false

      if (q) {
        const hay = [
          o.orderNumber,
          o.customerName,
          o.customerPhone,
          o.paymentReference ?? '',
          o.customerAddress ?? '',
        ]
          .join(' ')
          .toLowerCase()
        if (!hay.includes(q)) return false
      }

      return true
    })
  }, [orders, kpiTab, methodFilter, modeFilter, envFilter, search])

  const cycleMethod = () => {
    setMethodFilter((prev) =>
      prev === null ? 'mtn' : prev === 'mtn' ? 'orange' : prev === 'orange' ? 'cash' : null,
    )
  }

  const cycleMode = () => {
    setModeFilter((prev) => (prev === null ? 'delivery' : prev === 'delivery' ? 'pickup' : null))
  }

  const cycleEnv = () => {
    setEnvFilter((prev) => (prev === null ? 'live' : prev === 'live' ? 'test' : null))
  }

  const handleExportCsv = () => {
    const headers = [
      'Commande',
      'Date',
      'Client',
      'Telephone',
      'Mode',
      'Adresse',
      'Paiement',
      'Reference',
      'Statut',
      'Total',
      'Devise',
      'Environnement',
    ]
    const lines = [
      headers.join(','),
      ...filteredOrders.map((o) =>
        [
          o.orderNumber,
          o.createdAt,
          o.customerName,
          o.customerPhone,
          o.collectionMode,
          o.customerAddress ?? '',
          o.paymentMethod,
          o.paymentReference ?? '',
          o.status,
          o.total,
          merchant.currency,
          o.isTest ? 'Test' : 'Live',
        ]
          .map(escapeCsvCell)
          .join(','),
      ),
    ]
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `commandes-${merchant.slug}-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
    showToast(`${filteredOrders.length} commande(s) exportee(s) en CSV.`)
  }

  const runOrderMutation = async (key: string, fn: () => Promise<unknown>, successMsg: string) => {
    setBusyAction(key)
    try {
      await fn()
      showToast(successMsg)
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur operationnelle.', 'error')
    } finally {
      setBusyAction(null)
    }
  }

  const columns: DataTableColumn<StoreOrderRow>[] = [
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
      render: (row) => {
        const badge = orderStatusBadge(row.status)
        return <Badge variant={badge.variant}>{badge.label}</Badge>
      },
    },
    {
      key: 'paymentMethod',
      header: 'Paiement',
      render: (row) => (
        <div className="flex flex-col">
          <span className="text-[13px] text-[#1A1F36]">
            {paymentMethodLabel(row.paymentMethod)}
          </span>
          {row.paymentReference && (
            <span className="text-[11px] font-mono text-[#8792A2]">
              {row.paymentReference}
            </span>
          )}
        </div>
      ),
    },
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
      key: 'customer',
      header: 'Client',
      render: (row) => (
        <div className="flex flex-col">
          <span className="text-[13px] font-medium text-[#1A1F36]">{row.customerName}</span>
          <span className="text-[11px] text-[#697386]">+{row.customerPhone}</span>
        </div>
      ),
    },
    {
      key: 'delivery',
      header: 'Livraison',
      render: (row) =>
        row.collectionMode === 'pickup' ? (
          <Badge variant="neutral">Retrait</Badge>
        ) : row.delivery?.driverName ? (
          <div className="flex flex-col">
            <span className="text-[12px] font-medium text-[#1A1F36]">
              {row.delivery.driverName}
            </span>
            <span className="text-[11px] text-[#697386]">{row.delivery.status}</span>
          </div>
        ) : (
          <span className="text-[12px] text-[#8792A2]">Non assignee</span>
        ),
    },
    {
      key: 'createdAt',
      header: 'Date',
      render: (row) => (
        <span className="text-[12px] text-[#697386]">
          {new Date(row.createdAt).toLocaleString('fr-FR')}
        </span>
      ),
    },
  ]

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold tracking-tight text-[#1A1F36]">
            Commandes &amp; Paiements
          </h1>
          <p className="mt-0.5 text-[13px] text-[#697386]">
            Suivez les paiements NotchPay Mobile Money, commandes Cash et livraisons WhatsApp.
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          icon={<Download className="h-3.5 w-3.5" />}
          onClick={handleExportCsv}
        >
          Exporter CSV
        </Button>
      </div>

      <KpiFilterTabs
        activeId={kpiTab}
        onChange={setKpiTab}
        items={[
          { id: 'all', label: 'Toutes', value: kpi.all },
          { id: 'paid', label: 'Payees (MoMo)', value: kpi.paid },
          { id: 'awaiting', label: 'En attente', value: kpi.awaitingPayment },
          { id: 'cash', label: 'Cash', value: kpi.cash },
          { id: 'fulfillment', label: 'Pretes / Livrees', value: kpi.inProgressOrDelivered },
          { id: 'failed', label: 'Echouees / Annulees', value: kpi.failedOrCancelled },
        ]}
      />

      <FilterPillBar
        filters={[
          {
            id: 'method',
            label: 'Methode',
            activeValue: methodFilter ? paymentMethodLabel(methodFilter) : null,
            onClick: cycleMethod,
            onClear: () => setMethodFilter(null),
          },
          {
            id: 'mode',
            label: 'Mode',
            activeValue:
              modeFilter === 'delivery'
                ? 'Livraison'
                : modeFilter === 'pickup'
                  ? 'A emporter'
                  : null,
            onClick: cycleMode,
            onClear: () => setModeFilter(null),
          },
          {
            id: 'env',
            label: 'Environnement',
            activeValue: envFilter === 'live' ? 'Live' : envFilter === 'test' ? 'Test' : null,
            onClick: cycleEnv,
            onClear: () => setEnvFilter(null),
          },
        ]}
        rightActions={
          <div className="relative w-64">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-[#8792A2]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher CMD-, client, ref..."
              className="pl-8"
            />
          </div>
        }
      />

      <DataTable
        columns={columns}
        rows={filteredOrders}
        rowKey={(row) => row.id}
        onRowClick={(row) => setSelectedOrderId(row.id)}
        emptyTitle="Aucune commande trouvee"
        emptyDescription="Les commandes passees par vos clients sur WhatsApp apparaitront ici."
      />

      <SlideOverDrawer
        open={Boolean(selectedOrder)}
        title={selectedOrder ? `Commande ${selectedOrder.orderNumber}` : ''}
        subtitle={
          selectedOrder
            ? `${selectedOrder.total.toLocaleString('fr-FR')} ${merchant.currency} · ${paymentMethodLabel(
                selectedOrder.paymentMethod,
              )}`
            : undefined
        }
        onClose={() => setSelectedOrderId(null)}
        footer={
          selectedOrder &&
          selectedOrder.status !== 'delivered' &&
          selectedOrder.status !== 'cancelled' ? (
            <Button
              variant="danger"
              size="sm"
              loading={busyAction === 'cancel'}
              icon={<XCircle className="h-3.5 w-3.5" />}
              onClick={() =>
                runOrderMutation(
                  'cancel',
                  () => cancelStoreOrderFn({ data: { slug, orderId: selectedOrder.id } }),
                  `Commande ${selectedOrder.orderNumber} annulee.`,
                )
              }
            >
              Annuler la commande
            </Button>
          ) : undefined
        }
      >
        {selectedOrder && (
          <div className="space-y-5 text-[13px]">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={orderStatusBadge(selectedOrder.status).variant}>
                {orderStatusBadge(selectedOrder.status).label}
              </Badge>
              {selectedOrder.isTest && <Badge variant="warning">Sandbox / Test</Badge>}
              {selectedOrder.paymentStatus && (
                <Badge variant="neutral">NotchPay: {selectedOrder.paymentStatus}</Badge>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-[6px] border border-[#E5E7EB] bg-[#F7F9FC] p-3.5">
              <div>
                <p className="text-[11px] text-[#697386]">Client</p>
                <p className="font-medium text-[#1A1F36]">{selectedOrder.customerName}</p>
                <p className="text-[12px] text-[#697386]">+{selectedOrder.customerPhone}</p>
              </div>
              <div>
                <p className="text-[11px] text-[#697386]">Mode &amp; Adresse</p>
                <p className="font-medium text-[#1A1F36]">
                  {selectedOrder.collectionMode === 'pickup' ? 'A emporter' : 'Livraison'}
                  {selectedOrder.scheduledFor ? ` · ${selectedOrder.scheduledFor}` : ''}
                </p>
                <p className="text-[12px] text-[#697386]">
                  {selectedOrder.customerAddress ?? '-'}
                </p>
                {selectedOrder.deliveryLat && selectedOrder.deliveryLng && (
                  <a
                    href={`https://maps.google.com/?q=${selectedOrder.deliveryLat},${selectedOrder.deliveryLng}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-0.5 inline-block text-[11px] font-medium text-[#635BFF] hover:underline"
                  >
                    📍 Ouvrir dans Google Maps
                  </a>
                )}
              </div>
              <div>
                <p className="text-[11px] text-[#697386]">Telephone paiement</p>
                <p className="font-mono text-[12px] text-[#1A1F36]">
                  {selectedOrder.customerPaymentPhone ?? '-'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#697386]">Reference NotchPay</p>
                <p className="font-mono text-[12px] text-[#1A1F36]">
                  {selectedOrder.paymentReference ?? '-'}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-[12px] font-semibold uppercase tracking-wider text-[#697386]">
                Articles
              </p>
              <div className="divide-y divide-[#E5E7EB] rounded-[6px] border border-[#E5E7EB]">
                {selectedOrder.items.map((item) => {
                  const mods = formatItemModifiersText(item.selectedOptions, item.note)
                  return (
                    <div key={item.id} className="flex items-start justify-between px-3 py-2">
                      <div>
                        <div>
                          <span className="font-medium text-[#1A1F36]">{item.name}</span>
                          <span className="ml-2 text-[#697386]">× {item.quantity}</span>
                        </div>
                        {mods && <p className="mt-0.5 text-[11px] text-[#697386]">{mods}</p>}
                      </div>
                      <span className="font-medium text-[#1A1F36] tabular-nums">
                        {item.subtotal.toLocaleString('fr-FR')} {merchant.currency}
                      </span>
                    </div>
                  )
                })}
                <div className="flex items-center justify-between bg-[#F7F9FC] px-3 py-2 text-[#697386]">
                  <span>Frais de livraison</span>
                  <span className="tabular-nums">
                    {selectedOrder.deliveryFee.toLocaleString('fr-FR')} {merchant.currency}
                  </span>
                </div>
                <div className="flex items-center justify-between bg-[#F7F9FC] px-3 py-2 font-semibold text-[#1A1F36]">
                  <span>Total</span>
                  <span className="tabular-nums">
                    {selectedOrder.total.toLocaleString('fr-FR')} {merchant.currency}
                  </span>
                </div>
              </div>
            </div>

            {selectedOrder.status !== 'delivered' && selectedOrder.status !== 'cancelled' && (
              <div className="space-y-3 rounded-[6px] border border-[#E5E7EB] p-3.5">
                <p className="text-[12px] font-semibold uppercase tracking-wider text-[#697386]">
                  Actions operationnelles
                </p>

                <div className="flex flex-wrap gap-2">
                  {(selectedOrder.status === 'paid' || selectedOrder.status === 'confirmed') && (
                    <Button
                      variant="primary"
                      size="sm"
                      loading={busyAction === 'ready'}
                      icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                      onClick={() =>
                        runOrderMutation(
                          'ready',
                          () => markStoreOrderReadyFn({ data: { slug, orderId: selectedOrder.id } }),
                          `Commande ${selectedOrder.orderNumber} marquee prete et client notifie.`,
                        )
                      }
                    >
                      Marquer prete
                    </Button>
                  )}

                  <Button
                    variant="secondary"
                    size="sm"
                    loading={busyAction === 'delivered'}
                    icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                    onClick={() =>
                      runOrderMutation(
                        'delivered',
                        () =>
                          markStoreOrderDeliveredFn({ data: { slug, orderId: selectedOrder.id } }),
                        `Commande ${selectedOrder.orderNumber} marquee livree.`,
                      )
                    }
                  >
                    Marquer livree
                  </Button>
                </div>

                {selectedOrder.collectionMode === 'delivery' && (
                  <div className="space-y-2 border-t border-[#E5E7EB] pt-3">
                    <p className="text-[12px] font-medium text-[#1A1F36]">
                      Assigner un livreur
                      {selectedOrder.delivery?.driverName
                        ? ` (actuel : ${selectedOrder.delivery.driverName})`
                        : ''}
                    </p>
                    {drivers.length === 0 ? (
                      <p className="text-[12px] text-[#8792A2]">
                        Aucun livreur actif. Ajoutez-en un dans Zones &amp; Livreurs.
                      </p>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Select
                          value={selectedDriverId}
                          onChange={(e) => setSelectedDriverId(e.target.value)}
                        >
                          {drivers.map((drv) => (
                            <option key={drv.id} value={drv.id}>
                              {drv.name} (+{drv.phone})
                            </option>
                          ))}
                        </Select>
                        <Button
                          variant="primary"
                          size="md"
                          loading={busyAction === 'assign'}
                          disabled={!selectedDriverId}
                          icon={<Truck className="h-3.5 w-3.5" />}
                          onClick={() =>
                            runOrderMutation(
                              'assign',
                              () =>
                                assignStoreOrderDriverFn({
                                  data: {
                                    slug,
                                    orderId: selectedOrder.id,
                                    driverId: selectedDriverId,
                                  },
                                }),
                              'Livreur assigne et notifie sur WhatsApp.',
                            )
                          }
                        >
                          Assigner
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </SlideOverDrawer>
    </div>
  )
}
