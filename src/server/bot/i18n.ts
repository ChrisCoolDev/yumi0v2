export type Lang = 'fr' | 'en'

/**
 * Formats an integer currency amount with space thousands separators and the merchant's currency.
 */
export function formatPrice(amount: number, currency = 'FCFA'): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0
  const formatted = safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return `${formatted} ${currency || 'FCFA'}`
}

const EN_WORDS =
  /\b(?:hello|hi|hey|good morning|good afternoon|good evening|please|thanks|thank you|order|delivery|pickup|price|prices|how much|want|would like|cancel|help|yes|no|cart|status)\b/gi

const FR_WORDS =
  /\b(?:bonjour|bonsoir|salut|coucou|merci|svp|s'il vous plait|s'il te plait|commander|commande|livraison|emporter|prix|combien|je veux|voudrais|annuler|aide|oui|non|panier|quartier|statut|carte)\b/gi

/**
 * Detects French vs English only when clear lexical signals exist; preserves fallback otherwise.
 */
export function detectLanguage(text: string, fallback: Lang = 'fr'): Lang {
  const trimmed = text.trim()
  if (!trimmed || /^\d+$/.test(trimmed)) return fallback

  const enScore = trimmed.match(EN_WORDS)?.length ?? 0
  const frScore = trimmed.match(FR_WORDS)?.length ?? 0

  if (enScore > frScore) return 'en'
  if (frScore > enScore) return 'fr'
  return fallback
}

const RANDOM_ACK_WORDS = new Set([
  'ok',
  'okay',
  'okaay',
  'k',
  'kk',
  'oui',
  'yes',
  'non',
  'no',
  'merci',
  'thanks',
  'thank',
  'thx',
  'daccord',
  "d'accord",
  'dacc',
  'dac',
  'cool',
  'super',
  'top',
  'bien',
  'parfait',
  'genial',
  'génial',
  'nice',
  'great',
  'good',
  'lol',
  'mdr',
  'haha',
  'hahaha',
  'hehe',
  'yo',
  'salut',
  'coucou',
  'hello',
  'hi',
  'hey',
  'bonjour',
  'bonsoir',
  'cava',
  'ca va',
  'ça va',
  'exact',
  'voila',
  'voilà',
])

/**
 * Identifies short greetings/acknowledgements/emoji-only messages so active delivery guards or fallbacks don't waste LLM tokens.
 */
export function isRandomMessage(text: string): boolean {
  const cleaned = text.trim()
  if (!cleaned) return true

  // Normalize apostrophes before stripping punctuation & emojis
  const withoutEmojiAndPunct = cleaned
    .replace(/['’]/g, '')
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\p{P}\p{S}\s]+/gu, ' ')
    .trim()

  if (!withoutEmojiAndPunct) return true

  const normalized = withoutEmojiAndPunct.toLowerCase()
  if (RANDOM_ACK_WORDS.has(normalized)) return true

  return false
}

const MESSAGES = {
  fr: {
    welcome:
      'Bonjour {name} ! Bienvenue chez *{merchant}*.\nJe suis votre assistant commande. Comment souhaitez-vous recevoir votre commande ?',
    welcomeLight:
      'Salut {name} ! Je suis l’assistant IA de *{merchant}*. Tu peux commander par texte ou par vocal :)',
    askCollectionAfterBasket: 'Super choix ! Tu préfères en livraison ou à emporter ?',
    askSchedule: 'Tu veux ça pour quand ?',
    btnAsap: 'Maintenant (ASAP)',
    btnLater: 'Plus tard',
    askScheduleTime:
      'À quelle heure souhaites-tu ta commande ? (ex : _14h30_ ou _dans 45 min_)',
    scheduleTooShort: 'Précise simplement l’heure souhaitée (ex : _14h30_ ou _ce soir_).',
    askSavedAddress: 'On livre à ta dernière adresse ?\n📍 *{address}*',
    btnSameAddress: 'Même adresse',
    btnNewAddress: 'Nouvelle adresse',
    askAddressOrGps:
      'Partage ta *localisation WhatsApp* (📎 → Localisation) ou écris ton repère exact (ex : _Bonapriso, face pharmacie_).',
    askSavedPhone: 'Utiliser ton numéro {method} habituel (*+{phone}*) ?',
    btnUseSavedPhone: 'Oui, ce numéro',
    btnUseWaPhone: 'Mon n° WhatsApp',
    btnDelivery: 'Livraison',
    btnPickup: 'A emporter',
    askModeFallback: 'Choisissez *1* pour Livraison ou *2* pour A emporter.',
    askOrderAfterMode:
      'Parfait ({mode}) ! Envoyez vos articles (ex: *"2 pizzas et 1 jus"* ou *"2x #1"*) ou tapez *#menu* pour voir la carte.',
    helpText:
      '*Commandes utiles :*\n• *#menu* — Voir le catalogue\n• *#panier* — Voir votre panier\n• *#vider* / *#annuler* — Recommencer\n• *#id* — Voir votre numéro WhatsApp',
    cartEmpty: 'Votre panier est actuellement vide. Tapez *#menu* pour voir nos articles.',
    cartCleared: 'Votre panier a bien été vidé. Que souhaitez-vous commander ?',
    menuEmpty: 'Le catalogue de *{merchant}* est actuellement vide. Veuillez contacter la boutique.',
    confirmBody: 'Souhaitez-vous confirmer cette commande ?',
    btnConfirm: 'Confirmer',
    btnModify: 'Modifier',
    btnCancel: 'Annuler',
    modifyPrompt: 'Pas de problème ! Dites-moi ce que vous souhaitez ajouter ou retirer.',
    choosePayment: 'Comment souhaitez-vous régler cette commande ?',
    btnMtn: 'MTN MoMo',
    btnOrange: 'Orange Money',
    btnCash: 'Cash / Livraison',
    choosePaymentFallback: 'Veuillez sélectionner un mode de paiement parmi les boutons proposés.',
    askPaymentPhone:
      'Entrez le numéro Mobile Money ({method}) à débiter (ex: `6XXXXXXXX`), ou tapez *moi* pour utiliser `{phone}`.',
    invalidPhone:
      'Numéro invalide. Veuillez entrer un numéro camerounais valide (ex: `677123456`) ou *moi*.',
    askAddress:
      'Entrez votre adresse exacte ou un point de repère pour la livraison (ex: _Bonapriso, face pharmacie_).',
    addressTooShort:
      "L'adresse est trop courte. Veuillez préciser le quartier ou un point de repère (minimum 3 caractères).",
    cashOrderConfirmed:
      'Commande *{orderNumber}* confirmée !\n\n{invoice}\n\nNous préparons votre commande. Merci de votre confiance !',
    activeOrderAck:
      'Votre commande *{orderNumber}* est actuellement en cours ({status}). Tapez *statut* pour les détails ou *#annuler* pour annuler une commande en attente.',
    activeOrderStatus:
      'Suivi de votre commande *{orderNumber}* :\nStatut : *{status}*\nTotal : *{total}*',
    noActiveOrderToCancel: 'Aucune commande annulable en cours.',
    orderCancelled: 'Votre commande *{orderNumber}* a été annulée.',
    audioNotUnderstood:
      "Désolé, je n'ai pas réussi à comprendre votre note vocale. Pourriez-vous l'écrire en texte s'il vous plaît ?",
    imageNoCaption:
      "J'ai bien reçu votre image, mais je ne lis pas encore les photos sans texte. Écrivez-moi ce que vous souhaitez commander !",
    unsupportedMessage:
      'Désolé, je traite uniquement les messages texte, les notes vocales et les boutons WhatsApp.',
    aiFallback:
      'Je rencontre un léger souci technique pour analyser votre message. Tapez *#menu* pour voir la carte ou précisez votre numéro de produit (ex: _2x #1_).',
    clientModeEntered:
      'Mode test client activé pour *{merchant}*. Vos prochains messages simulent un client. Tapez *#merchant* pour revenir au mode gérant.',
    merchantModeRestored: 'Mode gérant restauré pour *{merchant}*. Tapez *aide* pour vos commandes.',
    cannotCancelConfirmed:
      'La commande *{orderNumber}* est déjà confirmée/en préparation et ne peut plus être annulée ici.',
    storeClosed:
      'Désolé, *{merchant}* est actuellement fermé et ne prend pas de nouvelles commandes pour le moment. À très vite !',
    storeClosedWithHours:
      'Désolé, *{merchant}* est actuellement fermé.\n🕒 Horaires : {hours}\nÀ très bientôt !',
    cashRestrictedFirstOrder:
      'ℹ️ Pour une première commande, le règlement se fait par *Mobile Money* (MTN / Orange). Dès ta 2ᵉ commande, le Cash sera débloqué !',
    cashRestrictedMaxAmount:
      'ℹ️ Pour les commandes supérieures à *{limit}*, le règlement se fait par *Mobile Money* (MTN / Orange).',
  },
  en: {
    welcome:
      'Hello {name}! Welcome to *{merchant}*.\nI am your ordering assistant. How would you like to receive your order?',
    welcomeLight:
      'Hi {name}! I am the AI assistant for *{merchant}*. You can order by text or voice note :)',
    askCollectionAfterBasket: 'Great choice! Is that for delivery or pickup?',
    askSchedule: 'When would you like this?',
    btnAsap: 'Now (ASAP)',
    btnLater: 'Later',
    askScheduleTime: 'What time would you like your order? (e.g. _2:30 PM_ or _in 45 min_)',
    scheduleTooShort: 'Please share a preferred time (e.g. _2:30 PM_ or _tonight_).',
    askSavedAddress: 'Deliver to your last saved address?\n📍 *{address}*',
    btnSameAddress: 'Same address',
    btnNewAddress: 'New address',
    askAddressOrGps:
      'Share your *WhatsApp Location pin* (📎 → Location) or type your exact landmark (e.g. _Bonapriso, opposite pharmacy_).',
    askSavedPhone: 'Use your saved {method} number (*+{phone}*)?',
    btnUseSavedPhone: 'Yes, use this',
    btnUseWaPhone: 'My WhatsApp n°',
    btnDelivery: 'Delivery',
    btnPickup: 'Pickup',
    askModeFallback: 'Please reply *1* for Delivery or *2* for Pickup.',
    askOrderAfterMode:
      'Got it ({mode})! Tell me what you would like to order (e.g. *"2 pizzas and 1 juice"* or *"2x #1"*), or send *#menu* to view the catalog.',
    helpText:
      '*Useful commands:*\n• *#menu* — View catalog\n• *#cart* — View your cart\n• *#clear* / *#cancel* — Start over\n• *#id* — Show your WhatsApp ID',
    cartEmpty: 'Your cart is currently empty. Send *#menu* to browse items.',
    cartCleared: 'Your cart has been cleared. What would you like to order?',
    menuEmpty: '*{merchant}* catalog has no active products right now.',
    confirmBody: 'Would you like to confirm this order?',
    btnConfirm: 'Confirm',
    btnModify: 'Modify',
    btnCancel: 'Cancel',
    modifyPrompt: 'No problem! Tell me what you want to add or remove.',
    choosePayment: 'How would you like to pay for this order?',
    btnMtn: 'MTN MoMo',
    btnOrange: 'Orange Money',
    btnCash: 'Cash',
    choosePaymentFallback: 'Please choose one of the available payment methods.',
    askPaymentPhone:
      'Enter the Mobile Money number ({method}) to charge (e.g. `6XXXXXXXX`), or reply *me* to use `{phone}`.',
    invalidPhone:
      'Invalid phone number. Please enter a valid Cameroon number (e.g. `677123456`) or *me*.',
    askAddress:
      'Please enter your exact delivery address or landmark (e.g. _Bonapriso, opposite pharmacy_).',
    addressTooShort:
      'Address is too short. Please include a landmark or street details (at least 3 characters).',
    cashOrderConfirmed:
      'Order *{orderNumber}* confirmed!\n\n{invoice}\n\nWe are preparing your order. Thank you!',
    activeOrderAck:
      'Your order *{orderNumber}* is currently *{status}*. Reply *status* for details.',
    activeOrderStatus:
      'Order *{orderNumber}* update:\nStatus: *{status}*\nTotal: *{total}*',
    noActiveOrderToCancel: 'No cancellable order found.',
    orderCancelled: 'Your order *{orderNumber}* has been cancelled.',
    audioNotUnderstood:
      'Sorry, I could not understand your voice note. Could you please send it as text?',
    imageNoCaption:
      'I received your image, please add text describing what you would like to order!',
    unsupportedMessage:
      'Sorry, I only support text messages, voice notes, and WhatsApp interactive buttons.',
    aiFallback:
      'I had trouble processing that message. Send *#menu* to browse products or specify product numbers (e.g. _2x #1_).',
    clientModeEntered:
      'Client test mode enabled for *{merchant}*. Send *#merchant* anytime to return to owner mode.',
    merchantModeRestored: 'Owner mode restored for *{merchant}*. Send *help* to list commands.',
    cannotCancelConfirmed:
      'Order *{orderNumber}* is already confirmed/in preparation and cannot be cancelled here.',
    storeClosed:
      'Sorry, *{merchant}* is currently closed and not accepting new orders right now. See you soon!',
    storeClosedWithHours:
      'Sorry, *{merchant}* is currently closed.\n🕒 Opening hours: {hours}\nSee you soon!',
    cashRestrictedFirstOrder:
      'ℹ️ First-time orders require *Mobile Money* (MTN / Orange). Cash unlocks automatically on your next order!',
    cashRestrictedMaxAmount:
      'ℹ️ Orders above *{limit}* require *Mobile Money* payment (MTN / Orange).',
  },
} as const

export type MessageKey = keyof typeof MESSAGES.fr

export function t(lang: Lang, key: MessageKey, vars?: Record<string, string | number>): string {
  let template: string = MESSAGES[lang]?.[key] ?? MESSAGES.fr[key]
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      template = template.replaceAll(`{${k}}`, String(v))
    }
  }
  return template
}

export function translateOrderStatus(status: string, lang: Lang): string {
  const mapFr: Record<string, string> = {
    awaiting_payment: 'En attente de paiement',
    pending: 'En attente',
    confirmed: 'Confirmée',
    preparing: 'En préparation',
    ready: 'Prête',
    delivering: 'En cours de livraison',
    en_route: 'En route',
    arrived: 'Livreur arrivé',
    delivered: 'Livrée',
    cancelled: 'Annulée',
    problem: 'Incident signalé',
  }
  const mapEn: Record<string, string> = {
    awaiting_payment: 'Awaiting payment',
    pending: 'Pending',
    confirmed: 'Confirmed',
    preparing: 'Preparing',
    ready: 'Ready',
    delivering: 'Out for delivery',
    en_route: 'On the way',
    arrived: 'Driver arrived',
    delivered: 'Delivered',
    cancelled: 'Cancelled',
    problem: 'Issue reported',
  }
  return (lang === 'en' ? mapEn : mapFr)[status] ?? status
}
