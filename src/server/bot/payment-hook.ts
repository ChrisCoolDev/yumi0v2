import { formatPrice, type Lang } from './i18n'

export interface MobileMoneyCheckoutHookParams {
  merchantId: string
  orderId: string
  orderNumber: string
  total: number
  currency: string
  paymentMethod: 'mtn' | 'orange'
  paymentPhone: string
  customerPhone: string
  lang: Lang
}

export interface MobileMoneyCheckoutHookResult {
  initiated: boolean
  message: string
}

/**
 * Phase 6 seam for NotchPay payment initiation and PaymentVerificationWorkflow.
 * In Phase 5, stores the order in `awaiting_payment` and returns clear next-step instructions.
 */
export async function initiateMobileMoneyCheckout(
  params: MobileMoneyCheckoutHookParams,
): Promise<MobileMoneyCheckoutHookResult> {
  const methodLabel = params.paymentMethod === 'mtn' ? 'MTN MoMo' : 'Orange Money'
  const formattedTotal = formatPrice(params.total, params.currency)

  const message =
    params.lang === 'en'
      ? [
          `Order *${params.orderNumber}* created (*${formattedTotal}* via ${methodLabel} on \`${params.paymentPhone}\`).`,
          'Automated Mobile Money push payment is being enabled in the next rollout phase.',
          'Reply *#cancel* to cancel this pending order.',
        ].join('\n')
      : [
          `Commande *${params.orderNumber}* enregistrée (*${formattedTotal}* via ${methodLabel} sur \`${params.paymentPhone}\`).`,
          "L'initiation automatique du paiement Mobile Money est en cours d'activation (étape suivante).",
          'Répondez *#annuler* pour annuler cette commande en attente.',
        ].join('\n')

  return {
    initiated: false,
    message,
  }
}
