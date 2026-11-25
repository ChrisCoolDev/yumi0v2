import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router'
import { ArrowRight, LogOut, ShieldCheck, Store } from 'lucide-react'
import { Badge, Button } from '@/components/ui'
import { signOut } from '@/lib/auth-client'
import { getCurrentSessionFn } from '@/server/auth.functions'

export const Route = createFileRoute('/select-store')({
  beforeLoad: async () => {
    const session = await getCurrentSessionFn()
    if (!session.user) {
      throw redirect({ to: '/login' })
    }
    return {
      user: session.user,
      memberships: session.memberships,
    }
  },
  component: SelectStorePage,
})

function SelectStorePage() {
  const { user, memberships } = Route.useRouteContext()
  const navigate = useNavigate()

  const handleSignOut = async () => {
    await signOut()
    await navigate({ to: '/login' })
  }

  return (
    <main className="min-h-screen bg-[#F7F9FC] px-4 py-14">
      <div className="mx-auto max-w-2xl">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-bold tracking-tight text-[#1A1F36]">
              Choisir un espace
            </h1>
            <p className="mt-1 text-[13px] text-[#697386]">
              Connecte en tant que <span className="font-medium text-[#1A1F36]">{user.email}</span>
            </p>
          </div>
          <Button variant="secondary" size="sm" icon={<LogOut className="h-3.5 w-3.5" />} onClick={handleSignOut}>
            Deconnexion
          </Button>
        </div>

        <div className="mt-6 space-y-3">
          {user.platformRole === 'super_admin' && (
            <Link
              to="/admin"
              className="flex items-center justify-between rounded-[8px] border border-[#635BFF]/40 bg-white p-4 transition-all hover:border-[#635BFF] hover:shadow-xs"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-[6px] bg-[#EEF2FF] text-[#635BFF]">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] font-semibold text-[#1A1F36]">
                      Vue Plateforme (Super Admin)
                    </span>
                    <Badge variant="primary">Admin</Badge>
                  </div>
                  <p className="text-[12px] text-[#697386]">
                    Gerer tous les commercants, invitations et webhooks.
                  </p>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-[#635BFF]" />
            </Link>
          )}

          {memberships.map((store) => (
            <Link
              key={store.merchantId}
              to="/store/$slug"
              params={{ slug: store.slug }}
              className="flex items-center justify-between rounded-[8px] border border-[#E5E7EB] bg-white p-4 transition-all hover:border-[#CBD5E1] hover:shadow-xs"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-[6px] bg-[#1A1F36] text-white">
                  <Store className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] font-semibold text-[#1A1F36]">{store.name}</span>
                    <Badge variant={store.status === 'active' ? 'success' : 'warning'}>
                      {store.status}
                    </Badge>
                  </div>
                  <p className="text-[12px] text-[#697386]">
                    /{store.slug} • Role : {store.role}
                  </p>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-[#697386]" />
            </Link>
          ))}

          {memberships.length === 0 && user.platformRole !== 'super_admin' && (
            <div className="rounded-[8px] border border-[#E5E7EB] bg-white p-8 text-center">
              <p className="text-[14px] font-medium text-[#1A1F36]">Aucun commerce associe</p>
              <p className="mt-1 text-[13px] text-[#697386]">
                Demandez a l&apos;administrateur de vous envoyer un lien d&apos;invitation pour votre boutique.
              </p>
            </div>
          )}
        </div>
      </div>
    </main>
  )
}
