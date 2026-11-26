import { eq } from 'drizzle-orm'
import { schema, type Database } from '@/db'
import type { AppEnv } from '@/lib/env'
import { logger } from '@/lib/logger'
import { loadMerchantNotchPayCredentials } from '../payments/settlement'
import {
  chargeNotchPayMobileMoney,
  getNotchPayChannel,
  initializeNotchPayPayment,
} from '../providers/notchpay'
import { formatPrice, type Lang } from './i18n'

export interface MobileMoneyCheckoutHookParams {
  db: Database
  appEnv: AppEnv
  paymentWorkflow?: Workflow
  merchantId: string
  merchantName: string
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
 * Initiates a NotchPay Mobile Money push charge, inserts the payment record,
 * and schedules the durable PaymentVerificationWorkflow.
 */
export async function initiateMobileMoneyCheckout(
  params: MobileMoneyCheckoutHookParams,
): Promise<MobileMoneyCheckoutHookResult> {
  const {
    db,
    appEnv,
    paymentWorkflow,
    merchantId,
    merchantName,
    orderId,
    orderNumber,
    total,
    currency,
    paymentMethod,
    paymentPhone,
    lang,
  } = params

  const methodLabel = paymentMethod === 'mtn' ? 'MTN MoMo' : 'Orange Money'
  const formattedTotal = formatPrice(total, currency)

  const creds = await loadMerchantNotchPayCredentials(
    db,
    merchantId,
    appEnv.APP_ENCRYPTION_KEY,
  )

  if (!creds) {
    await db
      .update(schema.orders)
      .set({ status: 'payment_failed', updatedAt: new Date() })
      .where(eq(schema.orders.id, orderId))

    return {
      initiated: false,
      message:
        lang === 'en'
          ? `Mobile Money is not configured for *${merchantName}* yet. Please reorder using Cash or contact the store.`
          : `Le paiement Mobile Money n'est pas encore configuré pour *${merchantName}*. Veuillez recommander en espèces ou contacter la boutique.`,
    }
  }

  const merchantRef = `${orderNumber}-${orderId.slice(0, 8)}`
  const initRes = await initializeNotchPayPayment(creds, {
    amount: total,
    currency: 'XAF',
    reference: merchantRef,
    description: `${merchantName} — ${orderNumber}`,
    phone: paymentPhone,
  })

  if (!initRes.success) {
    await db
      .update(schema.orders)
      .set({ status: 'payment_failed', updatedAt: new Date() })
      .where(eq(schema.orders.id, orderId))

    return {
      initiated: false,
      message:
        lang === 'en'
          ? `Unable to initiate ${methodLabel} payment for *${orderNumber}* (${initRes.error}). Reply *#menu* to try again.`
          : `Impossible d'initier le paiement ${methodLabel} pour *${orderNumber}* (${initRes.error}). Répondez *#menu* pour réessayer.`,
    }
  }

  await db
    .update(schema.orders)
    .set({
      paymentReference: initRes.providerReference,
      updatedAt: new Date(),
    })
    .where(eq(schema.orders.id, orderId))

  await db.insert(schema.payments).values({
    merchantId,
    orderId,
    provider: 'notchpay',
    providerReference: initRes.providerReference,
    method: paymentMethod,
    amount: total,
    currency: 'XAF',
    status: 'pending',
  })

  const chargeRes = await chargeNotchPayMobileMoney(creds, {
    providerReference: initRes.providerReference,
    channel: getNotchPayChannel(paymentMethod),
    phone: paymentPhone,
  })

  if (!chargeRes.success) {
    await Promise.all([
      db
        .update(schema.orders)
        .set({ status: 'payment_failed', updatedAt: new Date() })
        .where(eq(schema.orders.id, orderId)),
      db
        .update(schema.payments)
        .set({ status: 'failed', updatedAt: new Date() })
        .where(eq(schema.payments.providerReference, initRes.providerReference)),
    ])

    const fallbackLink = initRes.authorizationUrl
      ? `\n${lang === 'en' ? 'Payment link' : 'Lien de paiement'} : ${initRes.authorizationUrl}`
      : ''

    return {
      initiated: false,
      message:
        lang === 'en'
          ? `Mobile Money push to \`${paymentPhone}\` failed (${chargeRes.error}).${fallbackLink}`
          : `L'envoi de la demande ${methodLabel} sur \`${paymentPhone}\` a échoué (${chargeRes.error}).${fallbackLink}`,
    }
  }

  if (paymentWorkflow) {
    try {
      await paymentWorkflow.create({
        id: `pay-${orderId}`,
        params: {
          merchantId,
          orderId,
          orderNumber,
          providerReference: initRes.providerReference,
        },
      })
    } catch (error) {
      logger.warn('Failed to enqueue PaymentVerificationWorkflow', {
        merchantId,
        orderId,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  const ussdHint =
    paymentMethod === 'mtn'
      ? lang === 'en'
        ? 'Dial *#126#* if the prompt does not appear.'
        : 'Composez *#126#* si le menu de validation n’apparaît pas.'
      : lang === 'en'
        ? 'Dial *#150#* if the prompt does not appear.'
        : 'Composez *#150#* si le menu de validation n’apparaît pas.'

  const linkLine = initRes.authorizationUrl
    ? `\n${lang === 'en' ? 'Or pay online' : 'Ou payer en ligne'} : ${initRes.authorizationUrl}`
    : ''

  const message =
    lang === 'en'
      ? [
          `📲 *${methodLabel}* payment request sent to \`${paymentPhone}\` for *${orderNumber}* (*${formattedTotal}*).`,
          `Please confirm the payment on your phone. ${ussdHint}${linkLine}`,
          'We will confirm automatically as soon as your payment clears. Reply *#cancel* to cancel.',
        ].join('\n')
      : [
          `📲 Demande de paiement *${methodLabel}* envoyée au \`${paymentPhone}\` pour *${orderNumber}* (*${formattedTotal}*).`,
          `Validez le paiement sur votre téléphone. ${ussdHint}${linkLine}`,
          'Votre commande sera confirmée automatiquement dès réception. Répondez *#annuler* pour annuler.',
        ].join('\n')

  return {
    initiated: true,
    message,
  }
}
