import * as React from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { CheckCircle2, CreditCard, Store, Truck } from 'lucide-react'
import {
  Badge,
  Button,
  FormField,
  Input,
  NotificationBanner,
  Select,
  Textarea,
  useToast,
} from '@/components/ui'
import {
  getStoreOverviewFn,
  saveDriverFn,
  saveStorePaymentConfigFn,
  updateStoreProfileFn,
} from '@/server/store.functions'

export const Route = createFileRoute('/store/$slug/onboarding')({
  loader: async ({ params }) => {
    return await getStoreOverviewFn({ data: { slug: params.slug } })
  },
  component: StoreOnboardingPage,
})

function StoreOnboardingPage() {
  const { slug } = Route.useParams()
  const overview = Route.useLoaderData()
  const router = useRouter()
  const { showToast } = useToast()

  const [step, setStep] = React.useState<1 | 2 | 3>(
    overview.readiness.hasNotchPay ? 3 : 1,
  )
  const [saving, setSaving] = React.useState(false)

  // Step 1: Identity
  const [profile, setProfile] = React.useState({
    name: overview.merchant.name,
    description: overview.merchant.description,
    currency: overview.merchant.currency,
    language: (overview.merchant.language === 'en' ? 'en' : 'fr') as 'fr' | 'en',
    ownerPhone: overview.merchant.ownerPhone ?? '',
    testMode: overview.merchant.testMode,
  })

  // Step 2: NotchPay
  const [notchpay, setNotchpay] = React.useState({
    publicKey: overview.payment.publicKey,
    secretKey: '',
    webhookHash: '',
    sandbox: overview.payment.sandbox,
    enabledMethods: overview.payment.enabledMethods,
    allowPickup: overview.payment.allowPickup,
    allowDelivery: overview.payment.allowDelivery,
  })

  // Step 3: Driver
  const [driver, setDriver] = React.useState({
    name: 'Livreur principal',
    phone: '',
  })

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await updateStoreProfileFn({ data: { slug, ...profile } })
      showToast('Identite du store enregistree.')
      await router.invalidate()
      setStep(2)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur mise a jour.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleSaveNotchPay = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await saveStorePaymentConfigFn({ data: { slug, ...notchpay } })
      showToast('Cles NotchPay chiffrees et enregistrees.')
      await router.invalidate()
      setStep(3)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur NotchPay.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleSaveDriver = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await saveDriverFn({ data: { slug, name: driver.name, phone: driver.phone, status: 'active' } })
      showToast('Livreur configure ! Votre boutique est prete.')
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur livreur.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const steps = [
    { id: 1 as const, label: '1. Identite & IA', icon: Store, done: Boolean(overview.merchant.ownerPhone) },
    { id: 2 as const, label: '2. Compte NotchPay', icon: CreditCard, done: overview.readiness.hasNotchPay },
    { id: 3 as const, label: '3. Premier livreur', icon: Truck, done: overview.readiness.hasDrivers },
  ]

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-[24px] font-bold tracking-tight text-[#1A1F36]">
          Onboarding de la boutique
        </h1>
        <p className="mt-0.5 text-[13px] text-[#697386]">
          Configurez en 3 etapes votre identite, vos cles de paiement NotchPay chiffrees et votre premier livreur.
        </p>
      </div>

      {/* Stepper */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {steps.map((s) => {
          const Icon = s.icon
          const active = step === s.id
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setStep(s.id)}
              className={[
                'flex items-center justify-between rounded-[6px] border px-3.5 py-3 text-left transition-colors cursor-pointer',
                active
                  ? 'border-[#635BFF] bg-[#EEF2FF]/50 ring-1 ring-[#635BFF]'
                  : 'border-[#E5E7EB] bg-white hover:bg-[#F7F9FC]',
              ].join(' ')}
            >
              <div className="flex items-center gap-2">
                <Icon className={['h-4 w-4', active ? 'text-[#635BFF]' : 'text-[#697386]'].join(' ')} />
                <span className="text-[13px] font-medium text-[#1A1F36]">{s.label}</span>
              </div>
              {s.done && <CheckCircle2 className="h-4 w-4 text-[#05690D]" />}
            </button>
          )
        })}
      </div>

      {/* Step 1 */}
      {step === 1 && (
        <form
          onSubmit={handleSaveProfile}
          className="space-y-4 rounded-[8px] border border-[#E5E7EB] bg-white p-6"
        >
          <h2 className="text-[16px] font-semibold text-[#1A1F36]">Identite commerciale</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Nom du commerce" htmlFor="ob-name" required>
              <Input
                id="ob-name"
                value={profile.name}
                onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))}
                required
              />
            </FormField>
            <FormField
              label="WhatsApp proprietaire"
              htmlFor="ob-phone"
              helper="Numero qui recoit les alertes de nouvelles commandes."
            >
              <Input
                id="ob-phone"
                placeholder="2376XXXXXXXX"
                value={profile.ownerPhone}
                onChange={(e) => setProfile((p) => ({ ...p, ownerPhone: e.target.value }))}
              />
            </FormField>
          </div>

          <FormField
            label="Description pour l'assistant IA"
            htmlFor="ob-desc"
            helper="Ex: Restaurant specialise dans les grillades, burgers maison et jus naturels a Douala."
          >
            <Textarea
              id="ob-desc"
              value={profile.description}
              onChange={(e) => setProfile((p) => ({ ...p, description: e.target.value }))}
            />
          </FormField>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Devise" htmlFor="ob-curr">
              <Input
                id="ob-curr"
                value={profile.currency}
                onChange={(e) => setProfile((p) => ({ ...p, currency: e.target.value }))}
              />
            </FormField>
            <FormField label="Langue" htmlFor="ob-lang">
              <Select
                id="ob-lang"
                value={profile.language}
                onChange={(e) =>
                  setProfile((p) => ({ ...p, language: e.target.value as 'fr' | 'en' }))
                }
              >
                <option value="fr">Francais</option>
                <option value="en">English</option>
              </Select>
            </FormField>
          </div>

          <div className="flex justify-end border-t border-[#E5E7EB] pt-4">
            <Button type="submit" loading={saving}>
              Enregistrer et continuer
            </Button>
          </div>
        </form>
      )}

      {/* Step 2 */}
      {step === 2 && (
        <form
          onSubmit={handleSaveNotchPay}
          className="space-y-4 rounded-[8px] border border-[#E5E7EB] bg-white p-6"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-[16px] font-semibold text-[#1A1F36]">Cles NotchPay</h2>
            {overview.payment.configured && <Badge variant="success">Deja configure</Badge>}
          </div>

          <NotificationBanner
            variant="info"
            description="Vos cles secretes et votre Webhook Hash sont chiffres en AES-256-GCM avant stockage. Le Webhook Hash est obligatoire pour verifier chaque paiement."
          />

          <FormField label="Public Key" htmlFor="np-pk" required>
            <Input
              id="np-pk"
              placeholder="pk_test_... ou pk_live_..."
              value={notchpay.publicKey}
              onChange={(e) => setNotchpay((p) => ({ ...p, publicKey: e.target.value }))}
              required
            />
          </FormField>

          <FormField
            label="Secret Key"
            htmlFor="np-sk"
            helper={
              overview.payment.configured
                ? 'Laissez vide pour conserver la cle existante.'
                : undefined
            }
            required={!overview.payment.configured}
          >
            <Input
              id="np-sk"
              type="password"
              placeholder={overview.payment.configured ? '•••••••• (conservee)' : 'sk_test_...'}
              value={notchpay.secretKey}
              onChange={(e) => setNotchpay((p) => ({ ...p, secretKey: e.target.value }))}
              required={!overview.payment.configured}
            />
          </FormField>

          <FormField
            label="Webhook Hash"
            htmlFor="np-wh"
            helper={
              overview.payment.configured
                ? 'Laissez vide pour conserver le hash existant.'
                : 'Obligatoire pour empecher les faux callbacks de paiement.'
            }
            required={!overview.payment.configured}
          >
            <Input
              id="np-wh"
              type="password"
              placeholder={overview.payment.configured ? '•••••••• (conserve)' : 'wh_...'}
              value={notchpay.webhookHash}
              onChange={(e) => setNotchpay((p) => ({ ...p, webhookHash: e.target.value }))}
              required={!overview.payment.configured}
            />
          </FormField>

          <label className="flex items-center gap-2 text-[13px] text-[#444444]">
            <input
              type="checkbox"
              checked={notchpay.sandbox}
              onChange={(e) => setNotchpay((p) => ({ ...p, sandbox: e.target.checked }))}
            />
            Activer en mode Sandbox (Test)
          </label>

          <div className="flex justify-between border-t border-[#E5E7EB] pt-4">
            <Button variant="secondary" onClick={() => setStep(1)}>
              Retour
            </Button>
            <Button type="submit" loading={saving}>
              Chiffrer et continuer
            </Button>
          </div>
        </form>
      )}

      {/* Step 3 */}
      {step === 3 && (
        <form
          onSubmit={handleSaveDriver}
          className="space-y-4 rounded-[8px] border border-[#E5E7EB] bg-white p-6"
        >
          <h2 className="text-[16px] font-semibold text-[#1A1F36]">Premier livreur WhatsApp</h2>
          <p className="text-[13px] text-[#697386]">
            Ce numero pourra repondre « pris », « arrive », « livre » directement au bot sur WhatsApp.
          </p>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Nom du livreur" htmlFor="dr-name" required>
              <Input
                id="dr-name"
                value={driver.name}
                onChange={(e) => setDriver((p) => ({ ...p, name: e.target.value }))}
                required
              />
            </FormField>
            <FormField label="Numero WhatsApp" htmlFor="dr-phone" required>
              <Input
                id="dr-phone"
                placeholder="2376XXXXXXXX"
                value={driver.phone}
                onChange={(e) => setDriver((p) => ({ ...p, phone: e.target.value }))}
                required
              />
            </FormField>
          </div>

          <div className="flex items-center justify-between border-t border-[#E5E7EB] pt-4">
            <Button variant="secondary" onClick={() => setStep(2)}>
              Retour
            </Button>
            <div className="flex items-center gap-2">
              <Link to="/store/$slug" params={{ slug }}>
                <Button variant="subtle">Aller a l&apos;accueil</Button>
              </Link>
              <Button type="submit" loading={saving}>
                Enregistrer le livreur
              </Button>
            </div>
          </div>
        </form>
      )}
    </div>
  )
}
