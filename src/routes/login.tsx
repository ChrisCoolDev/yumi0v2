import * as React from 'react'
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { Store } from 'lucide-react'
import { Button, FormField, Input, NotificationBanner } from '@/components/ui'
import { signIn } from '@/lib/auth-client'
import { getCurrentSessionFn } from '@/server/auth.functions'

export const Route = createFileRoute('/login')({
  beforeLoad: async () => {
    const session = await getCurrentSessionFn()
    if (session.user) {
      if (session.user.platformRole === 'super_admin') {
        throw redirect({ to: '/admin' })
      }
      if (session.memberships.length === 1) {
        throw redirect({
          to: '/store/$slug',
          params: { slug: session.memberships[0].slug },
        })
      }
      throw redirect({ to: '/select-store' })
    }
    return { dbConfigured: session.dbConfigured }
  },
  component: LoginPage,
})

function LoginPage() {
  const navigate = useNavigate()
  const { dbConfigured } = Route.useRouteContext()
  const [email, setEmail] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)

    try {
      const res = await signIn.email({ email: email.trim(), password })
      if (res.error) {
        setError(res.error.message || 'Identifiants invalides.')
        return
      }

      const session = await getCurrentSessionFn()
      if (session.user?.platformRole === 'super_admin') {
        await navigate({ to: '/admin' })
        return
      }
      if (session.memberships.length === 1) {
        await navigate({
          to: '/store/$slug',
          params: { slug: session.memberships[0].slug },
        })
        return
      }
      await navigate({ to: '/select-store' })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la connexion.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex min-h-screen flex-col justify-center bg-[#F7F9FC] px-4 py-12">
      <div className="mx-auto w-full max-w-[400px]">
        <div className="mb-7 flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-[6px] bg-[#635BFF] text-white shadow-[0_1px_1px_0_rgba(10,33,86,0.16)]">
            <Store className="h-4 w-4" />
          </div>
          <span className="text-[16px] font-semibold tracking-tight text-[#1A1F36]">
            Shoper
          </span>
        </div>

        <div className="rounded-[8px] border border-[#E5E7EB] bg-white p-7 shadow-[0_3px_6px_0_rgba(0,0,0,0.06),0_7px_14px_0_rgba(48,49,61,0.04)]">
          <h1 className="text-[20px] font-bold tracking-tight text-[#1A1F36]">
            Connexion a votre compte
          </h1>
          <p className="mt-1 text-[13px] text-[#697386]">
            Accedez a votre portail commercant ou a la plateforme.
          </p>

          {!dbConfigured && (
            <NotificationBanner
              variant="warning"
              className="mt-4"
              title="Base non configuree :"
              description="Renseignez DATABASE_URL et BETTER_AUTH_SECRET pour activer l'authentification."
            />
          )}

          {error && (
            <NotificationBanner variant="danger" className="mt-4" description={error} />
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <FormField label="Adresse e-mail" htmlFor="login-email" required>
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                placeholder="vous@commerce.cm"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </FormField>

            <FormField label="Mot de passe" htmlFor="login-password" required>
              <Input
                id="login-password"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </FormField>

            <Button type="submit" loading={loading} className="mt-2 w-full">
              Se connecter
            </Button>
          </form>
        </div>

        <p className="mt-6 text-center text-[12px] text-[#697386]">
          Vous avez recu un lien d&apos;invitation ? Ouvrez-le directement pour activer votre boutique.
        </p>
      </div>
    </main>
  )
}
