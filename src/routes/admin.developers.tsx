import * as React from 'react'
import { createFileRoute } from '@tanstack/react-router'
import {
  Badge,
  DataTable,
  FilterPillBar,
  SlideOverDrawer,
  type DataTableColumn,
} from '@/components/ui'
import { listPlatformWebhookEventsFn } from '@/server/platform.functions'

export const Route = createFileRoute('/admin/developers')({
  loader: async () => {
    return await listPlatformWebhookEventsFn()
  },
  component: AdminDevelopersPage,
})

type WebhookEventRow = Awaited<ReturnType<typeof listPlatformWebhookEventsFn>>[number]

function AdminDevelopersPage() {
  const events = Route.useLoaderData()
  const [providerFilter, setProviderFilter] = React.useState<'all' | 'whatsapp' | 'notchpay'>('all')
  const [selected, setSelected] = React.useState<WebhookEventRow | null>(null)

  const filtered = React.useMemo(() => {
    return events.filter((e) => providerFilter === 'all' || e.provider === providerFilter)
  }, [events, providerFilter])

  const columns: DataTableColumn<WebhookEventRow>[] = [
    {
      key: 'provider',
      header: 'Provider',
      render: (row) => (
        <Badge variant={row.provider === 'whatsapp' ? 'primary' : 'neutral'}>
          {row.provider}
        </Badge>
      ),
    },
    {
      key: 'merchant',
      header: 'Commerce',
      render: (row) => (
        <span className="text-[13px] text-[#1A1F36]">{row.merchantName ?? 'Plateforme'}</span>
      ),
    },
    {
      key: 'eventType',
      header: 'Evenement',
      render: (row) => <code className="text-[12px]">{row.eventType ?? '-'}</code>,
    },
    {
      key: 'signatureValid',
      header: 'HMAC',
      render: (row) => (
        <Badge variant={row.signatureValid ? 'success' : 'danger'}>
          {row.signatureValid ? 'Valide' : 'Invalide'}
        </Badge>
      ),
    },
    {
      key: 'status',
      header: 'Statut',
      render: (row) => (
        <Badge
          variant={
            row.status === 'processed'
              ? 'success'
              : row.status === 'failed' || row.status === 'rejected'
                ? 'danger'
                : 'neutral'
          }
        >
          {row.status}
        </Badge>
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
      <div>
        <h1 className="text-[24px] font-bold tracking-tight text-[#1A1F36]">
          Developers — Journal Webhooks
        </h1>
        <p className="mt-0.5 text-[13px] text-[#697386]">
          Audit des webhooks Meta Cloud API et NotchPay recus par la plateforme.
        </p>
      </div>

      <FilterPillBar
        filters={[
          {
            id: 'provider',
            label: 'Provider',
            activeValue: providerFilter === 'all' ? null : providerFilter,
            onClick: () =>
              setProviderFilter(
                providerFilter === 'all'
                  ? 'whatsapp'
                  : providerFilter === 'whatsapp'
                    ? 'notchpay'
                    : 'all',
              ),
            onClear: () => setProviderFilter('all'),
          },
        ]}
      />

      <DataTable
        columns={columns}
        rows={filtered}
        rowKey={(row) => row.id}
        onRowClick={(row) => setSelected(row)}
        emptyTitle="Aucun webhook recu"
        emptyDescription="Les evenements Meta WhatsApp et NotchPay apparaitront ici des l'activation des webhooks en Phase 4 & 6."
      />

      <SlideOverDrawer
        open={Boolean(selected)}
        title="Details de l'evenement webhook"
        subtitle={selected ? `${selected.provider} • ${selected.id}` : undefined}
        onClose={() => setSelected(null)}
      >
        {selected && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-[13px]">
              <div>
                <p className="text-[#697386]">Statut</p>
                <p className="font-medium text-[#1A1F36]">{selected.status}</p>
              </div>
              <div>
                <p className="text-[#697386]">Signature HMAC</p>
                <p className="font-medium text-[#1A1F36]">
                  {selected.signatureValid ? 'Valide' : 'Invalide'}
                </p>
              </div>
              {selected.errorMessage && (
                <div className="col-span-2">
                  <p className="text-[#697386]">Erreur</p>
                  <p className="text-[#B3063D]">{selected.errorMessage}</p>
                </div>
              )}
            </div>
            <div>
              <p className="mb-1.5 text-[12px] font-semibold text-[#1A1F36]">Payload JSON</p>
              <pre className="max-h-[420px] overflow-auto rounded-[6px] border border-[#E5E7EB] bg-[#F7F9FC] p-3 text-[12px] text-[#1A1F36]">
                {selected.payloadJson}
              </pre>
            </div>
          </div>
        )}
      </SlideOverDrawer>
    </div>
  )
}
