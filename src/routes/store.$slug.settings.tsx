import * as React from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Image as ImageIcon, Store, Upload } from 'lucide-react'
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
import { uploadCompressedMediaToR2 } from '@/lib/image-compress'
import {
  getStoreOverviewFn,
  saveStorePaymentConfigFn,
  saveStoreWhatsAppConfigFn,
  updateStoreProfileFn,
} from '@/server/store.functions'

export const Route = createFileRoute('/store/$slug/settings')({
  loader: async ({ params }) => {
    return await getStoreOverviewFn({ data: { slug: params.slug } })
  },
  component: StoreSettingsPage,
})

function StoreSettingsPage() {
  const { slug } = Route.useParams()
  const data = Route.useLoaderData()
  const router = useRouter()
  const { showToast } = useToast()

  const [savingProfile, setSavingProfile] = React.useState(false)
  const [uploadingCover, setUploadingCover] = React.useState(false)
  const [uploadingLogo, setUploadingLogo] = React.useState(false)
  const [savingPayment, setSavingPayment] = React.useState(false)
  const [savingWa, setSavingWa] = React.useState(false)

  const [profile, setProfile] = React.useState({
    name: data.merchant.name,
    description: data.merchant.description,
    currency: data.merchant.currency,
    language: (data.merchant.language === 'en' ? 'en' : 'fr') as 'fr' | 'en',
    ownerPhone: data.merchant.ownerPhone ?? '',
    testMode: data.merchant.testMode,
    isOpen: data.merchant.isOpen,
    openingHoursText: data.merchant.openingHoursText,
    coverImageUrl: data.merchant.coverImageUrl,
    logoImageUrl: data.merchant.logoImageUrl,
    addressText: data.merchant.addressText,
    deliveryTimeText: data.merchant.deliveryTimeText,
    maxCashOrderAmount:
      data.merchant.maxCashOrderAmount !== null ? String(data.merchant.maxCashOrderAmount) : '',
    requireMomoFirstOrder: data.merchant.requireMomoFirstOrder,
  })

  const handleBrandingUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'cover' | 'logo',
  ) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const setBusy = kind === 'cover' ? setUploadingCover : setUploadingLogo
    setBusy(true)
    try {
      const { url } = await uploadCompressedMediaToR2(slug, file, kind)
      setProfile((p) =>
        kind === 'cover' ? { ...p, coverImageUrl: url } : { ...p, logoImageUrl: url },
      )
      showToast(
        kind === 'cover'
          ? 'Banniere envoyee sur R2. Pensez a enregistrer le profil.'
          : 'Logo envoye sur R2. Pensez a enregistrer le profil.',
      )
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur upload image.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const [payment, setPayment] = React.useState({
    publicKey: data.payment.publicKey,
    secretKey: '',
    webhookHash: '',
    sandbox: data.payment.sandbox,
    enabledMethods: data.payment.enabledMethods,
    allowPickup: data.payment.allowPickup,
    allowDelivery: data.payment.allowDelivery,
  })

  const [wa, setWa] = React.useState({
    phoneNumberId: data.whatsapp.phoneNumberId,
    accessToken: '',
    wabaId: data.whatsapp.wabaId,
    displayPhone: data.whatsapp.displayPhone,
    flowId: data.whatsapp.flowId,
  })

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingProfile(true)
    try {
      await updateStoreProfileFn({
        data: {
          slug,
          ...profile,
          maxCashOrderAmount: profile.maxCashOrderAmount.trim()
            ? Number(profile.maxCashOrderAmount)
            : null,
        },
      })
      showToast('Profil du commerce mis a jour.')
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur profil.', 'error')
    } finally {
      setSavingProfile(false)
    }
  }

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingPayment(true)
    try {
      await saveStorePaymentConfigFn({ data: { slug, ...payment } })
      setPayment((p) => ({ ...p, secretKey: '', webhookHash: '' }))
      showToast('Parametres de paiement enregistres.')
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur paiement.', 'error')
    } finally {
      setSavingPayment(false)
    }
  }

  const handleSaveWa = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingWa(true)
    try {
      await saveStoreWhatsAppConfigFn({ data: { slug, ...wa } })
      setWa((w) => ({ ...w, accessToken: '' }))
      showToast('Configuration WhatsApp Cloud API mise a jour.')
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur WhatsApp.', 'error')
    } finally {
      setSavingWa(false)
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div>
        <h1 className="text-[24px] font-bold tracking-tight text-[#1A1F36]">
          Paiements & Bot
        </h1>
        <p className="mt-0.5 text-[13px] text-[#697386]">
          Gerez l&apos;identite IA, vos methodes de paiement actives et vos identifiants chiffres.
        </p>
      </div>

      {/* Store Profile */}
      <form
        onSubmit={handleSaveProfile}
        className="space-y-4 rounded-[8px] border border-[#E5E7EB] bg-white p-6"
      >
        <h2 className="text-[16px] font-semibold text-[#1A1F36]">Identite & Assistant IA</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Nom commercial" htmlFor="s-name" required>
            <Input
              id="s-name"
              value={profile.name}
              onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))}
              required
            />
          </FormField>
          <FormField label="WhatsApp proprietaire" htmlFor="s-phone">
            <Input
              id="s-phone"
              placeholder="2376XXXXXXXX"
              value={profile.ownerPhone}
              onChange={(e) => setProfile((p) => ({ ...p, ownerPhone: e.target.value }))}
            />
          </FormField>
        </div>

        <FormField label="Description pour l'IA" htmlFor="s-desc">
          <Textarea
            id="s-desc"
            value={profile.description}
            onChange={(e) => setProfile((p) => ({ ...p, description: e.target.value }))}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Devise" htmlFor="s-curr">
            <Input
              id="s-curr"
              value={profile.currency}
              onChange={(e) => setProfile((p) => ({ ...p, currency: e.target.value }))}
            />
          </FormField>
          <FormField label="Langue par defaut" htmlFor="s-lang">
            <Select
              id="s-lang"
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

        <div className="space-y-4 rounded-[6px] border border-[#E5E7EB] bg-[#F7F9FC] p-4">
          <p className="text-[13px] font-semibold text-[#1A1F36]">
            Identite de la vitrine (/m/{slug})
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <span className="block text-[12px] font-medium text-[#1A1F36]">
                Banniere de couverture (HD R2)
              </span>
              {profile.coverImageUrl ? (
                <img
                  src={profile.coverImageUrl}
                  alt="Banniere vitrine"
                  className="h-24 w-full rounded-[6px] border border-[#E5E7EB] object-cover"
                />
              ) : (
                <div className="flex h-24 w-full items-center justify-center rounded-[6px] border border-dashed border-[#CBD5E1] bg-white text-[#8792A2]">
                  <ImageIcon className="h-5 w-5" />
                </div>
              )}
              <div className="flex items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12px] font-medium text-[#1A1F36] hover:bg-[#F7F9FC]">
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingCover ? 'Envoi...' : 'Importer banniere'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleBrandingUpload(e, 'cover')}
                    disabled={uploadingCover}
                  />
                </label>
                {profile.coverImageUrl && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setProfile((p) => ({ ...p, coverImageUrl: '' }))}
                  >
                    Retirer
                  </Button>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-[12px] font-medium text-[#1A1F36]">
                Logo circulaire (HD R2)
              </span>
              <div className="flex items-center gap-3">
                {profile.logoImageUrl ? (
                  <img
                    src={profile.logoImageUrl}
                    alt="Logo boutique"
                    className="h-16 w-16 rounded-full border border-[#E5E7EB] object-cover"
                  />
                ) : (
                  <div className="flex h-16 w-16 items-center justify-center rounded-full border border-dashed border-[#CBD5E1] bg-white text-[#8792A2]">
                    <Store className="h-5 w-5" />
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12px] font-medium text-[#1A1F36] hover:bg-[#F7F9FC]">
                    <Upload className="h-3.5 w-3.5" />
                    {uploadingLogo ? 'Envoi...' : 'Importer logo'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleBrandingUpload(e, 'logo')}
                      disabled={uploadingLogo}
                    />
                  </label>
                  {profile.logoImageUrl && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setProfile((p) => ({ ...p, logoImageUrl: '' }))}
                    >
                      Retirer
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Adresse physique (optionnel)" htmlFor="s-addr">
              <Input
                id="s-addr"
                placeholder="Ex: Bonapriso, Rue Koloko, Douala"
                value={profile.addressText}
                onChange={(e) => setProfile((p) => ({ ...p, addressText: e.target.value }))}
              />
            </FormField>
            <FormField label="Delai de livraison affiche (optionnel)" htmlFor="s-deliv-time">
              <Input
                id="s-deliv-time"
                placeholder="Ex: Livraison en 25-35 min"
                value={profile.deliveryTimeText}
                onChange={(e) => setProfile((p) => ({ ...p, deliveryTimeText: e.target.value }))}
              />
            </FormField>
          </div>
        </div>

        <div className="space-y-3 rounded-[6px] border border-[#E5E7EB] bg-[#F7F9FC] p-4">
          <p className="text-[13px] font-semibold text-[#1A1F36]">
            Ouverture &amp; Anti-fraude Espèces (Cash)
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-[13px] font-medium text-[#1A1F36]">
                <input
                  type="checkbox"
                  checked={profile.isOpen}
                  onChange={(e) => setProfile((p) => ({ ...p, isOpen: e.target.checked }))}
                />
                Boutique ouverte aux commandes WhatsApp
              </label>
              <FormField label="Horaires affichés si fermé (optionnel)" htmlFor="s-hours">
                <Input
                  id="s-hours"
                  placeholder="Lun–Dim : 10h00 – 22h30"
                  value={profile.openingHoursText}
                  onChange={(e) =>
                    setProfile((p) => ({ ...p, openingHoursText: e.target.value }))
                  }
                />
              </FormField>
            </div>
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-[13px] font-medium text-[#1A1F36]">
                <input
                  type="checkbox"
                  checked={profile.requireMomoFirstOrder}
                  onChange={(e) =>
                    setProfile((p) => ({ ...p, requireMomoFirstOrder: e.target.checked }))
                  }
                />
                Exiger Mobile Money sur la 1ʳᵉ commande client
              </label>
              <FormField
                label={`Plafond Cash maximum (${profile.currency || 'FCFA'}, optionnel)`}
                htmlFor="s-maxcash"
              >
                <Input
                  id="s-maxcash"
                  type="number"
                  min={0}
                  placeholder="Ex: 15000 (vide = illimité)"
                  value={profile.maxCashOrderAmount}
                  onChange={(e) =>
                    setProfile((p) => ({ ...p, maxCashOrderAmount: e.target.value }))
                  }
                />
              </FormField>
            </div>
          </div>
        </div>

        <div className="flex justify-end border-t border-[#E5E7EB] pt-4">
          <Button type="submit" size="sm" loading={savingProfile}>
            Enregistrer le profil
          </Button>
        </div>
      </form>

      {/* Payment Method Settings + NotchPay */}
      <form
        onSubmit={handleSavePayment}
        className="space-y-5 rounded-[8px] border border-[#E5E7EB] bg-white p-6"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[16px] font-semibold text-[#1A1F36]">
              Methodes de paiement & NotchPay
            </h2>
            <p className="text-[12px] text-[#697386]">
              Activez les moyens de paiement proposes aux clients dans WhatsApp.
            </p>
          </div>
          <Badge variant={data.payment.configured ? 'success' : 'warning'}>
            {data.payment.configured ? 'Configure' : 'Manquant'}
          </Badge>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="flex items-center justify-between rounded-[6px] border border-[#E5E7EB] px-3.5 py-2.5 text-[13px]">
            <span className="font-medium text-[#1A1F36]">MTN MoMo</span>
            <input
              type="checkbox"
              checked={payment.enabledMethods.mtn}
              onChange={(e) =>
                setPayment((p) => ({
                  ...p,
                  enabledMethods: { ...p.enabledMethods, mtn: e.target.checked },
                }))
              }
            />
          </label>
          <label className="flex items-center justify-between rounded-[6px] border border-[#E5E7EB] px-3.5 py-2.5 text-[13px]">
            <span className="font-medium text-[#1A1F36]">Orange Money</span>
            <input
              type="checkbox"
              checked={payment.enabledMethods.orange}
              onChange={(e) =>
                setPayment((p) => ({
                  ...p,
                  enabledMethods: { ...p.enabledMethods, orange: e.target.checked },
                }))
              }
            />
          </label>
          <label className="flex items-center justify-between rounded-[6px] border border-[#E5E7EB] px-3.5 py-2.5 text-[13px]">
            <span className="font-medium text-[#1A1F36]">Especes (Cash)</span>
            <input
              type="checkbox"
              checked={payment.enabledMethods.cash}
              onChange={(e) =>
                setPayment((p) => ({
                  ...p,
                  enabledMethods: { ...p.enabledMethods, cash: e.target.checked },
                }))
              }
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-6 text-[13px] text-[#444444]">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={payment.allowDelivery}
              onChange={(e) => setPayment((p) => ({ ...p, allowDelivery: e.target.checked }))}
            />
            Autoriser la livraison
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={payment.allowPickup}
              onChange={(e) => setPayment((p) => ({ ...p, allowPickup: e.target.checked }))}
            />
            Autoriser le retrait en magasin
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={payment.sandbox}
              onChange={(e) => setPayment((p) => ({ ...p, sandbox: e.target.checked }))}
            />
            Mode Sandbox NotchPay
          </label>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <FormField label="Public Key" htmlFor="sp-pk" required>
            <Input
              id="sp-pk"
              value={payment.publicKey}
              onChange={(e) => setPayment((p) => ({ ...p, publicKey: e.target.value }))}
              required
            />
          </FormField>
          <FormField
            label="Secret Key (chiffree)"
            htmlFor="sp-sk"
            required={!data.payment.configured}
          >
            <Input
              id="sp-sk"
              type="password"
              placeholder={data.payment.configured ? '•••••••• (conservee)' : 'sk_...'}
              value={payment.secretKey}
              onChange={(e) => setPayment((p) => ({ ...p, secretKey: e.target.value }))}
              required={!data.payment.configured}
            />
          </FormField>
          <FormField
            label="Webhook Hash (chiffre)"
            htmlFor="sp-wh"
            required={!data.payment.configured}
          >
            <Input
              id="sp-wh"
              type="password"
              placeholder={data.payment.configured ? '•••••••• (conserve)' : 'wh_...'}
              value={payment.webhookHash}
              onChange={(e) => setPayment((p) => ({ ...p, webhookHash: e.target.value }))}
              required={!data.payment.configured}
            />
          </FormField>
        </div>

        <div className="flex justify-end border-t border-[#E5E7EB] pt-4">
          <Button type="submit" size="sm" loading={savingPayment}>
            Enregistrer NotchPay
          </Button>
        </div>
      </form>

      {/* WhatsApp Cloud API */}
      <form
        onSubmit={handleSaveWa}
        className="space-y-4 rounded-[8px] border border-[#E5E7EB] bg-white p-6"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[16px] font-semibold text-[#1A1F36]">WhatsApp Cloud API</h2>
            <p className="text-[12px] text-[#697386]">
              Identifiants Meta associes a ce commerce.
            </p>
          </div>
          <Badge variant={data.whatsapp.configured ? 'success' : 'neutral'}>
            {data.whatsapp.configured ? 'Connecte' : 'Non configure'}
          </Badge>
        </div>

        <NotificationBanner
          variant="info"
          description="Le token d'acces Meta est chiffre en AES-256-GCM. Laissez le champ vide pour conserver le token actuel."
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Phone Number ID" htmlFor="wa-pnid" required>
            <Input
              id="wa-pnid"
              value={wa.phoneNumberId}
              onChange={(e) => setWa((w) => ({ ...w, phoneNumberId: e.target.value }))}
              required
            />
          </FormField>
          <FormField
            label="Access Token Meta"
            htmlFor="wa-token"
            required={!data.whatsapp.configured}
          >
            <Input
              id="wa-token"
              type="password"
              placeholder={data.whatsapp.configured ? '•••••••• (conserve)' : 'EAAG...'}
              value={wa.accessToken}
              onChange={(e) => setWa((w) => ({ ...w, accessToken: e.target.value }))}
              required={!data.whatsapp.configured}
            />
          </FormField>
          <FormField label="WABA ID (optionnel)" htmlFor="wa-waba">
            <Input
              id="wa-waba"
              value={wa.wabaId}
              onChange={(e) => setWa((w) => ({ ...w, wabaId: e.target.value }))}
            />
          </FormField>
          <FormField label="Numero affiche (optionnel)" htmlFor="wa-disp">
            <Input
              id="wa-disp"
              placeholder="+237 6XX XX XX XX"
              value={wa.displayPhone}
              onChange={(e) => setWa((w) => ({ ...w, displayPhone: e.target.value }))}
            />
          </FormField>
          <FormField label="WhatsApp Flow ID (optionnel)" htmlFor="wa-flow">
            <Input
              id="wa-flow"
              placeholder="ID du Flow Meta (Lot 3)"
              value={wa.flowId}
              onChange={(e) => setWa((w) => ({ ...w, flowId: e.target.value }))}
            />
          </FormField>
        </div>

        <div className="flex justify-end border-t border-[#E5E7EB] pt-4">
          <Button type="submit" size="sm" loading={savingWa}>
            Enregistrer WhatsApp
          </Button>
        </div>
      </form>
    </div>
  )
}
