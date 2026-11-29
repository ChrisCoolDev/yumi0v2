import * as React from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { Copy } from 'lucide-react'
import {
  Badge,
  Button,
  DataTable,
  Input,
  SlideOverDrawer,
  useToast,
  type DataTableColumn,
} from '@/components/ui'
import { getStoreWebhookEventsFn } from '@/server/store.functions'

export const Route = createFileRoute('/store/$slug/developers')({
  loader: async ({ params }) => {
    return await getStoreWebhookEventsFn({ data: { slug: params.slug } })
  },
  component: StoreDevelopersPage,
})

type StoreEventRow = Awaited<ReturnType<typeof getStoreWebhookEventsFn>>['events'][number]

function StoreDevelopersPage() {
  const { endpoints, events } = Route.useLoaderData()
  const { showToast } = useToast()
  const [selected, setSelected] = React.useState<StoreEventRow | null>(null)

  const copyText = async (text: string) => {
    await navigator.clipboard.writeText(text)
    showToast('URL copiee dans le presse-papiers.')
  }

  const columns: DataTableColumn<StoreEventRow>[] = [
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
      key: 'eventType',
      header: 'Evenement',
      render: (row) => <code className="text-[12px]">{row.eventType ?? '-'}</code>,
    },
    {
      key: 'signatureValid',
      header: 'Signature',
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
        <Badge variant={row.status === 'processed' ? 'success' : 'neutral'}>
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
          Developers — Webhooks
        </h1>
        <p className="mt-0.5 text-[13px] text-[#697386]">
          Endpoints a renseigner dans Meta Developers et NotchPay, et journal de vos evenements.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-[8px] border border-[#E5E7EB] bg-white p-4 space-y-2">
          <p className="text-[13px] font-semibold text-[#1A1F36]">Webhook WhatsApp Cloud API</p>
          <div className="flex items-center gap-2">
            <Input readOnly value={endpoints.whatsapp} />
            <Button
              variant="secondary"
              size="md"
              icon={<Copy className="h-3.5 w-3.5" />}
              onClick={() => copyText(endpoints.whatsapp)}
            >
              Copier
            </Button>
          </div>
        </div>

        <div className="rounded-[8px] border border-[#E5E7EB] bg-white p-4 space-y-2">
          <p className="text-[13px] font-semibold text-[#1A1F36]">Endpoint WhatsApp Flow (Data v3)</p>
          <div className="flex items-center gap-2">
            <Input readOnly value={endpoints.whatsappFlow} />
            <Button
              variant="secondary"
              size="md"
              icon={<Copy className="h-3.5 w-3.5" />}
              onClick={() => copyText(endpoints.whatsappFlow)}
            >
              Copier
            </Button>
          </div>
        </div>

        <div className="rounded-[8px] border border-[#E5E7EB] bg-white p-4 space-y-2">
          <p className="text-[13px] font-semibold text-[#1A1F36]">Webhook NotchPay</p>
          <div className="flex items-center gap-2">
            <Input readOnly value={endpoints.notchpay} />
            <Button
              variant="secondary"
              size="md"
              icon={<Copy className="h-3.5 w-3.5" />}
              onClick={() => copyText(endpoints.notchpay)}
            >
              Copier
            </Button>
          </div>
        </div>
      </div>

      <DataTable
        columns={columns}
        rows={events}
        rowKey={(row) => row.id}
        onRowClick={(row) => setSelected(row)}
        emptyTitle="Aucun evenement enregistre"
        emptyDescription="Les webhooks recus pour votre commerce apparaitront ici."
      />

      <SlideOverDrawer
        open={Boolean(selected)}
        title="Payload webhook"
        subtitle={selected ? `${selected.provider} • ${selected.id}` : undefined}
        onClose={() => setSelected(null)}
      >
        {selected && (
          <pre className="max-h-[500px] overflow-auto rounded-[6px] border border-[#E5E7EB] bg-[#F7F9FC] p-3 text-[12px] text-[#1A1F36]">
            {selected.payloadJson}
          </pre>
        )}
      </SlideOverDrawer>
    </div>
  )
}
