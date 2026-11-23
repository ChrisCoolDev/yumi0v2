/**
 * Internationalization Module
 * Supports French (fr) and English (en)
 */

// Per-user language preference
const userLanguages = new Map();

/**
 * Detect language from a text message
 */
function detectLanguage(text) {
  const t = text.toLowerCase();

  const englishWords = [
    'hello', 'hi', 'hey', 'good morning', 'good evening', 'good afternoon',
    'i want', 'i need', 'please', 'thank you', 'thanks', 'yes', 'no',
    'order', 'menu', 'cart', 'pay', 'deliver', 'how much', 'what',
    'can i', 'give me', 'add', 'remove', 'confirm', 'cancel',
  ];

  const frenchWords = [
    'bonjour', 'salut', 'bonsoir', 'bonne', 'je veux', 'je voudrais',
    's\'il', 'merci', 'oui', 'non', 'commande', 'panier', 'payer',
    'livraison', 'combien', 'donne', 'ajoute', 'confirmer', 'annuler',
    'c\'est', 'du ', 'des ', 'une ', 'le ', 'la ',
  ];

  let enScore = 0;
  let frScore = 0;

  for (const w of englishWords) {
    if (t.includes(w)) enScore++;
  }
  for (const w of frenchWords) {
    if (t.includes(w)) frScore++;
  }

  return enScore > frScore ? 'en' : 'fr';
}

/**
 * Get or detect user language
 */
function getUserLanguage(sender) {
  return userLanguages.get(sender) || 'fr';
}

/**
 * Set user language (detected on first message)
 */
function setUserLanguage(sender, lang) {
  userLanguages.set(sender, lang);
}

/**
 * Clear user language
 */
function clearUserLanguage(sender) {
  userLanguages.delete(sender);
}

// ─── Translation strings ────────────────────────────────

const translations = {
  // Greeting
  greeting: {
    fr: (name, resto) => `Salut ${name} ! 👋 Bienvenue chez ${resto || 'nous'}.`,
    en: (name, resto) => `Hi ${name}! 👋 Welcome to ${resto || 'our place'}.`,
  },
  readyToOrder: {
    fr: 'Voici notre menu, dis-moi ce qui te ferait plaisir par message ou note vocale!',
    en: 'Here is our menu, tell me what you\'d like by text or voice note!',
  },

  // Cart
  cartEmpty: {
    fr: 'Ton panier est vide.',
    en: 'Your cart is empty.',
  },
  cartCleared: {
    fr: 'Panier vidé !',
    en: 'Cart cleared!',
  },
  resetDone: {
    fr: 'Conversation réinitialisée.',
    en: 'Conversation reset.',
  },
  cancelled: {
    fr: 'Opération annulée.',
    en: 'Operation cancelled.',
  },

  // Invoice
  orderSummary: {
    fr: 'Résumé de commande :',
    en: 'Order summary:',
  },
  total: {
    fr: 'Total',
    en: 'Total',
  },

  // Confirmation
  confirmOrModify: {
    fr: 'Ta commande est prête à être envoyée !\n\nPour la confirmer, reponds : Confirmer\nPour la modifier, reponds : Modifier',
    en: 'Your order is ready to be sent!\n\nTo confirm, reply: Confirm\nTo modify, reply: Modify',
  },
  confirmPrompt: {
    fr: 'On valide ? Réponds *Confirmer* pour confirmer la commande ou *Modifier* pour changer.',
    en: 'Ready? Reply *Confirm* to send the order or *Modify* to change it.',
  },
  modifyOk: {
    fr: 'OK, tu peux modifier ton panier. Dis-moi ce que tu veux ajouter ou retirer.\n\nPour vider le panier : #vider',
    en: 'OK, you can modify your cart. Tell me what to add or remove.\n\nTo clear: #vider',
  },

  // Payment
  paymentChoice: {
    fr: 'Super ! Comment préfères-tu régler ?\n\n1. MTN MoMo\n2. Orange Money\n3. Espèces à la livraison\n\n*Reponds par 1, 2 ou 3 pour choisir le moyen de paiement*',
    en: 'Great! How would you like to pay?\n\n1. MTN MoMo\n2. Orange Money\n3. Cash on delivery\n\n*Reply 1, 2, or 3 to select your payment method*',
  },
  paymentRepeat: {
    fr: 'Réponds:\n1 pour MTN MoMo,\n 2 pour Orange Money,\n 3 pour Espèces à la livraison :\n\n1. MTN MoMo\n2. Orange ',
    en: 'Reply:\n1 for MTN MoMo,\n2 for Orange Money,\n3 for Cash on delivery:\n\n1. MTN MoMo\n2. Orange ',
  },
  mtnSelected: {
    fr: 'MTN MoMo.\nEntre ton numéro MTN :',
    en: 'MTN MoMo.\nEnter your MTN number : ',
  },
  orangeSelected: {
    fr: 'Orange Money.\nEntre ton numéro Orange :',
    en: 'Orange Money.\nEnter your Orange number:',
  },
  cashSelected: {
    fr: 'Ça marche pour les espèces ! \nIndique-moi ton adresse de livraison (Quartier + un repère clair) :',
    en: 'Cash it is! \nPlease send your delivery address (Neighborhood + a clear landmark):',
  },
  invalidPhone: {
    fr: 'Numéro invalide. Ex : 650000000',
    en: 'Invalid number. E.g.: 650000000',
  },
  phoneRegistered: {
    fr: (phone) => `C'est noté pour le numéro ${phone}.\nMaintenant, indique-moi ton adresse de livraison (Quartier + repère) :`,
    en: (phone) => `Noted for number ${phone}.\nNow, please send your delivery address (Neighborhood + landmark):`,
  },
  addressTooShort: {
    fr: 'Hmm, c\'est un peu court pour que le livreur te trouve facilement. Précise ton quartier et un repère stp.',
    en: 'Hmm, that\'s a bit short for the driver to find you. Please provide your neighborhood and a landmark.',
  },
  selectZone: {
    fr: 'Choisis ta zone de livraison (tape le chiffre) :\n\n',
    en: 'Select your delivery zone (type the number):\n\n',
  },
  invalidZone: {
    fr: 'Zone invalide. Choisis un chiffre dans la liste.',
    en: 'Invalid zone. Choose a number from the list.',
  },

  // Cash confirmation
  orderConfirmed: {
    fr: (num) => `C'est validé ! Ta commande #${num} part en cuisine.\nPense à enregistrer notre numéro dans tes contacts pour la prochaine fois !`,
    en: (num) => `All set! Your order #${num} is going to the kitchen.\nDon't forget to save our number in your contacts for next time!`,
  },
  cashDetails: {
    fr: (addr, total) => `Espèces à la livraison\n${addr}\nTotal : *${total}*`,
    en: (addr, total) => `Cash on delivery\n${addr}\nTotal: *${total}*`,
  },
  willNotify: {
    fr: 'On te tient au courant dès que c\'est en route :)',
    en: 'We\'ll keep you posted once it\'s on the way :)',
  },

  // Mobile Money
  paymentInProgress: {
    fr: (method) => `Paiement ${method} en cours...`,
    en: (method) => `${method} payment in progress...`,
  },
  enterPin: {
    fr: (total) => `Montant : *${total}*\nUn pop-up va s'afficher sur ton téléphone, entre ton code PIN.`,
    en: (total) => `Amount: *${total}*\nA pop-up will appear on your phone, enter your PIN.`,
  },
  noNotification: {
    fr: 'Si pas de notification, tape #annuler et réessaie.',
    en: 'If no notification, type #annuler and retry.',
  },
  paymentReceived: {
    fr: 'Paiement reçu !',
    en: 'Payment received!',
  },
  paymentFailed: {
    fr: 'Le paiement a été refusé (fonds insuffisants ou annulé).\n\nChoisis une autre méthode :\n1. MTN MoMo\n2. Orange Money\n3. Espèces à la livraison',
    en: 'Payment was refused (insufficient funds or cancelled).\n\nChoose another method:\n1. MTN MoMo\n2. Orange Money\n3. Cash on delivery',
  },
  paymentPending: {
    fr: 'Ton paiement est en cours. Valide sur ton téléphone.\n\nSi ça bloque, tape #annuler.',
    en: 'Your payment is being processed. Confirm on your phone.\n\nIf stuck, type #annuler.',
  },
  paymentError: {
    fr: () => `Oups, le paiement n'a pas pu aboutir.\n\nChoisis un autre moyen de paiement :\n1. MTN MoMo\n2. Orange Money\n3. Espèces à la livraison`,
    en: () => `Oops, the payment could not be completed.\n\nChoose another payment method:\n1. MTN MoMo\n2. Orange Money\n3. Cash on delivery`,
  },
  orderInPreparation: {
    fr: (num, total) => `C'est validé ! Ta commande #${num} part en préparation.\nPense à enregistrer notre numéro dans tes contacts pour la prochaine fois !`,
    en: (num, total) => `All set! Your order #${num} is being prepared.\nDon't forget to save our number in your contacts for next time!`,
  },

  // Delivery status
  deliveryPreparing: {
    fr: 'Ta commande est en cours de préparation !',
    en: 'Your order is being prepared!',
  },
  deliveryReady: {
    fr: 'Ta commande est prête ! Nous la passons au livreur.',
    en: 'Your order is ready! We are giving it to the driver.',
  },
  deliveryAssigned: {
    fr: 'Notre livreur a été assigné à ta livraison. On te tient au courant :)',
    en: 'Our driver has been assigned to your delivery. We\'ll keep you posted :)',
  },
  deliveryEnRoute: {
    fr: 'Notre livreur est en route vers toi !',
    en: 'Our driver is on the way to you!',
  },
  deliveryArrived: {
    fr: 'Notre livreur est arrivé à ton adresse ! Descends récupérer ta commande :)',
    en: 'Our driver has arrived! Come get your order :)',
  },
  deliveryDone: {
    fr: 'C\'est livré ! Bon appétit :)',
    en: 'Delivered! Enjoy your meal :)',
  },
  deliveryProblem: {
    fr: 'Il y a un souci avec ta livraison. Un responsable va te contacter rapidement.',
    en: 'There\'s an issue with your delivery. Someone will contact you shortly.',
  },

  // Catalog
  catalogHeader: {
    fr: '*Notre menu*',
    en: '*Our menu*',
  },
  catalogFooter: {
    fr: 'Alors, qu\'est-ce qui te tente aujourd\'hui ? :)',
    en: 'So, what are you craving today? :)',
  },

  // Existing items
  existingItems: {
    fr: 'Tu as déjà des articles dans ton panier.',
    en: 'You already have items in your cart.',
  },

  // Error
  technicalError: {
    fr: 'Désolé, j\'ai un souci technique. Réessaie dans un instant.',
    en: 'Sorry, technical issue. Try again in a moment.',
  },
};

/**
 * Get a translated string
 * Usage: t(sender, 'greeting', 'Chris') or t(sender, 'cartEmpty')
 */
function t(sender, key, ...args) {
  const lang = getUserLanguage(sender);
  const entry = translations[key];

  if (!entry) return key;

  const value = entry[lang] || entry['fr'];

  if (typeof value === 'function') {
    return value(...args);
  }

  return value;
}

module.exports = {
  detectLanguage,
  getUserLanguage,
  setUserLanguage,
  clearUserLanguage,
  t,
  translations,
};
