import * as React from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { CheckCircle2, ShieldAlert, Store } from 'lucide-react'
import { Badge, Button, FormField, Input, NotificationBanner } from '@/components/ui'
import { acceptInvitationFn, getInvitationInfoFn } from '@/server/auth.functions'

export const Route = createFileRoute('/invite/$token')({
  loader: async ({ params }) => {
    return await getInvitationInfoFn({ data: { token: params.token } })
  },
  component: InviteAcceptPage,
})

function InviteAcceptPage() {
  const { token } = Route.useParams()
  const loaderData = Route.useLoaderData()
  const navigate = useNavigate()

  const [name, setName] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [confirmPassword, setConfirmPassword] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  if (!loaderData.valid || !loaderData.invitation) {
    const reasonText =
      loaderData.reason === 'already_accepted'
        ? 'Cette invitation a deja ete utilisee. Connectez-vous avec vos identifiants.'
        : loaderData.reason === 'expired'
          ? "Ce lien d'invitation a expire. Demandez un nouveau lien a votre administrateur."
          : "Ce lien d'invitation est introuvable ou invalide."

    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F7F9FC] px-4 py-12">
        <div className="w-full max-w-[420px] rounded-[8px] border border-[#E5E7EB] bg-white p-7 text-center shadow-[0_3px_6px_0_rgba(0,0,0,0.06)]">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#F9E4F1] text-[#B3063D]">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-[18px] font-semibold text-[#1A1F36]">Invitation indisponible</h1>
          <p className="mt-2 text-[13px] text-[#697386]">{reasonText}</p>
          <div className="mt-6">
            <Link to="/login">
              <Button variant="primary" className="w-full">
                Aller a la connexion
              </Button>
            </Link>
          </div>
        </div>
      </main>
    )
  }

  const { invitation } = loaderData

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (password.length < 8) {
      setError('Le mot de passe doit contenir au moins 8 caracteres.')
      return
    }
    if (password !== confirmPassword) {
      setError('Les deux mots de passe ne correspondent pas.')
      return
    }

    setLoading(true)
    try {
      const res = await acceptInvitationFn({
        data: {
          token,
          name: name.trim(),
          password,
        },
      })
      await navigate({
        to: '/store/$slug',
        params: { slug: res.merchantSlug },
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur lors de l'activation.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex min-h-screen flex-col justify-center bg-[#F7F9FC] px-4 py-12">
      <div className="mx-auto w-full max-w-[440px]">
        <div className="mb-6 flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-[6px] bg-[#635BFF] text-white">
            <Store className="h-4 w-4" />
          </div>
          <span className="text-[16px] font-semibold text-[#1A1F36]">Shoper Onboarding</span>
        </div>

        <div className="rounded-[8px] border border-[#E5E7EB] bg-white p-7 shadow-[0_3px_6px_0_rgba(0,0,0,0.06),0_7px_14px_0_rgba(48,49,61,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <Badge variant="primary" icon={<CheckCircle2 className="h-3 w-3" />}>
              Invitation active
            </Badge>
            <span className="text-[12px] text-[#697386]">Role : {invitation.role}</span>
          </div>

          <h1 className="mt-4 text-[20px] font-bold tracking-tight text-[#1A1F36]">
            Activez votre store {invitation.merchantName}
          </h1>
          <p className="mt-1 text-[13px] text-[#697386]">
            Creez votre acces administrateur pour gerer vos commandes WhatsApp, votre catalogue et vos paiements NotchPay.
          </p>

          {error && <NotificationBanner variant="danger" className="mt-4" description={error} />}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <FormField label="E-mail associe" htmlFor="inv-email">
              <Input id="inv-email" type="email" value={invitation.email} disabled />
            </FormField>

            <FormField label="Votre nom complet" htmlFor="inv-name" required>
              <Input
                id="inv-name"
                type="text"
                placeholder="Ex: Jean-Paul Mbarga"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </FormField>

            <FormField
              label="Mot de passe"
              htmlFor="inv-password"
              helper="Minimum 8 caracteres."
              required
            >
              <Input
                id="inv-password"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </FormField>

            <FormField label="Confirmer le mot de passe" htmlFor="inv-password-confirm" required>
              <Input
                id="inv-password-confirm"
                type="password"
                placeholder="••••••••"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </FormField>

            <Button type="submit" loading={loading} className="mt-2 w-full">
              Activer mon acces commercant
            </Button>
          </form>
        </div>
      </div>
    </main>
  )
}
