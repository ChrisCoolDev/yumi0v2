import { createFileRoute } from '@tanstack/react-router'
import { CheckCircle2, Database, Layers, ShieldCheck } from 'lucide-react'

export const Route = createFileRoute('/')({
  component: FoundationHome,
})

function FoundationHome() {
  const checks = [
    {
      icon: Layers,
      title: 'TanStack Start + Cloudflare Workers',
      detail: 'Runtime edge TypeScript strict, pret pour Workers AI, Queues et Durable Objects.',
    },
    {
      icon: Database,
      title: 'Neon PostgreSQL + Drizzle ORM',
      detail: 'Schema multi-tenant complet et migrations SQL versionnees.',
    },
    {
      icon: ShieldCheck,
      title: 'Chiffrement & Validation E.164',
      detail: 'Web Crypto AES-256-GCM, HMAC-SHA256 et normalisation libphonenumber-js.',
    },
  ]

  return (
    <main className="min-h-screen bg-[#F7F9FC] text-[#0A2540] antialiased">
      <div className="mx-auto max-w-3xl px-6 py-20">
        <div className="rounded-xl border border-[#E3E8EE] bg-white p-8 shadow-xs">
          <div className="flex items-center justify-between gap-4 border-b border-[#E3E8EE] pb-6">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full bg-[#EEF2FF] px-3 py-1 text-xs font-medium text-[#635BFF]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Phase 1 — Socle operationnel
              </div>
              <h1 className="mt-3 text-2xl font-semibold tracking-tight text-[#0A2540]">
                Shoper — WhatsApp Commerce Platform
              </h1>
              <p className="mt-1 text-sm text-[#425466]">
                Fondation full-stack prete pour l&apos;authentification, le portail commercant et le moteur bot.
              </p>
            </div>
          </div>

          <div className="mt-6 grid gap-4">
            {checks.map((item) => {
              const Icon = item.icon
              return (
                <div
                  key={item.title}
                  className="flex items-start gap-3.5 rounded-lg border border-[#E3E8EE] bg-[#F7F9FC] p-4"
                >
                  <div className="rounded-md bg-white p-2 text-[#635BFF] shadow-2xs ring-1 ring-[#E3E8EE]">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-medium text-[#0A2540]">{item.title}</h2>
                    <p className="mt-0.5 text-xs text-[#425466]">{item.detail}</p>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="mt-6 flex items-center justify-between border-t border-[#E3E8EE] pt-5 text-xs text-[#697386]">
            <span>Endpoint sante : <code className="rounded bg-[#F7F9FC] px-1.5 py-0.5 text-[#0A2540]">/api/health</code></span>
            <span>Prochaine etape : Phase 2 (Better Auth + Design System Stripe)</span>
          </div>
        </div>
      </div>
    </main>
  )
}
