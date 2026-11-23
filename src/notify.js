/**
 * Notification Module
 * Sends WhatsApp messages to merchant, driver, and clients
 * Uses WhatsApp Cloud API (HTTP) instead of Baileys socket.
 */

const { sendTextMessage, sendTextMessages, sendButtonMessage } = require('./whatsapp-api');
const { getCachedDefaultMerchant, getMerchantKey, normalizePhone } = require('./merchant');

const CURRENCY = process.env.CURRENCY || 'FCFA';

function resolveMerchant(scope) {
  if (scope?.merchant) return scope.merchant;
  if (scope?.id || scope?.slug) return scope;
  if (scope?.merchantId) return { id: scope.merchantId };
  return getCachedDefaultMerchant();
}

/**
 * Get Cloud API credentials for a merchant
 */
function getCredentials(merchant) {
  return {
    phoneNumberId: merchant?.whatsapp?.phoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID,
    accessToken: merchant?.whatsapp?.accessToken || process.env.WHATSAPP_ACCESS_TOKEN,
  };
}

/**
 * Send a message to a specific phone number
 */
async function sendMessage(phone, text, scope) {
  const merchant = resolveMerchant(scope);
  const { phoneNumberId, accessToken } = getCredentials(merchant);
  if (!phoneNumberId || !accessToken) {
    console.error('❌ WhatsApp credentials missing for merchant:', merchant?.name);
    return false;
  }

  try {
    await sendTextMessage(phoneNumberId, accessToken, phone, text);
    return true;
  } catch (error) {
    console.error('Erreur envoi message:', error.message);
    return false;
  }
}

/**
 * Send multiple messages as separate bubbles (PayParrot style)
 */
async function sendMessages(phone, messages, scope) {
  const merchant = resolveMerchant(scope);
  const { phoneNumberId, accessToken } = getCredentials(merchant);
  if (!phoneNumberId || !accessToken) return;

  try {
    await sendTextMessages(phoneNumberId, accessToken, phone, messages);
  } catch (error) {
    console.error(`Erreur envoi de messages multiples: ${error.message}`);
  }
}

/**
 * Send a button message to a specific phone number
 */
async function sendButtonMsg(phone, bodyText, buttons, scope) {
  const merchant = resolveMerchant(scope);
  const { phoneNumberId, accessToken } = getCredentials(merchant);
  if (!phoneNumberId || !accessToken) return false;

  try {
    await sendButtonMessage(phoneNumberId, accessToken, phone, bodyText, buttons);
    return true;
  } catch (error) {
    console.error('Erreur envoi boutons:', error.message);
    return false;
  }
}

/**
 * Notify merchant about a new order
 */
async function notifyMerchant(order, customerName) {
  const merchant = resolveMerchant(order);
  const ownerPhone = normalizePhone(merchant.ownerPhone || process.env.MERCHANT_PHONE);
  const { phoneNumberId, accessToken } = getCredentials(merchant);
  if (!phoneNumberId || !accessToken || !ownerPhone) return false;

  const itemsTotal = order.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const deliveryFee = order.deliveryFee || 0;
  const total = itemsTotal + deliveryFee;
  
  const items = order.items
    .map((i) => `${i.quantity}x ${i.name} - ${(i.price * i.quantity).toLocaleString('fr-FR')} ${CURRENCY}`)
    .join('\n');

  const paymentLabel = order.paymentMethod === 'cash'
    ? 'Espèces à la livraison'
    : order.paymentMethod === 'mtn'
      ? 'MTN MoMo - payé'
      : 'Orange Money - payé';

  const messages = [
    `Nouvelle commande #${order.orderNumber} !`,
    `${items}\n\nSous-total : ${itemsTotal.toLocaleString('fr-FR')} ${CURRENCY}\nLivraison : ${deliveryFee.toLocaleString('fr-FR')} ${CURRENCY}\n*Total : ${total.toLocaleString('fr-FR')} ${CURRENCY}*\n\nPaiement : ${paymentLabel}`,
  ];

  if (order.customerAddress) {
    let deliveryMsg = `Livraison : ${order.customerAddress}`;
    if (order.customerPhone) {
      deliveryMsg += `\nClient : ${customerName} - ${order.customerPhone}`;
    }
    messages.push(deliveryMsg);
  }

  const configuredDriverPhone = merchant.drivers?.[0]?.phone || normalizePhone(process.env.DELIVERY_PHONE);
  if (configuredDriverPhone) {
    messages.push(`Réponds "livreur ${order.orderNumber}" pour assigner le livreur.`);
  } else {
    messages.push(`Réponds "prêt ${order.orderNumber.replace('CMD-', '')}" quand c'est prêt.`);
  }

  try {
    await sendTextMessages(phoneNumberId, accessToken, ownerPhone, messages);
    console.log(`Notification envoyée au commerçant (#${order.orderNumber})`);
  } catch (error) {
    console.error(`Erreur notification commerçant: ${error.message}`);
  }
  return true;
}

/**
 * Notify merchant with a simple text
 */
async function notifyMerchantText(text, scope) {
  const merchant = resolveMerchant(scope);
  const ownerPhone = normalizePhone(merchant.ownerPhone || process.env.MERCHANT_PHONE);
  if (!ownerPhone) return false;
  try {
    return await sendMessage(ownerPhone, text, merchant);
  } catch (error) {
    console.error(`Erreur notification texte commerçant: ${error.message}`);
    return false;
  }
}

/**
 * Send delivery details to the driver
 */
async function notifyDriver(deliveryInfo) {
  const merchant = resolveMerchant(deliveryInfo);
  const driverPhone = normalizePhone(
    deliveryInfo.driverPhone ||
    merchant.drivers?.[0]?.phone ||
    process.env.DELIVERY_PHONE,
  );
  const { phoneNumberId, accessToken } = getCredentials(merchant);
  if (!phoneNumberId || !accessToken || !driverPhone) return false;

  const items = deliveryInfo.items
    .map((i) => `${i.quantity}x ${i.name}`)
    .join(', ');

  const paymentNote = deliveryInfo.paymentMethod === 'cash'
    ? `${deliveryInfo.total.toLocaleString('fr-FR')} FCFA - espèces à récupérer`
    : `Déjà payé en ligne`;

  const messages = [
    `Nouvelle livraison #${deliveryInfo.orderNumber} !`,
    `${items}\n${paymentNote}`,
    `Adresse : ${deliveryInfo.address}${deliveryInfo.clientPhone ? `\nClient : ${deliveryInfo.clientPhone}` : ''}`,
    `Réponds "pris" quand tu pars, "arrivé" sur place, "livré" une fois terminé.`,
  ];

  try {
    await sendTextMessages(phoneNumberId, accessToken, driverPhone, messages);
    console.log(`Livreur notifié pour #${deliveryInfo.orderNumber}`);
    return true;
  } catch (error) {
    console.error(`Erreur notification livreur: ${error.message}`);
    return false;
  }
}

/**
 * Send status update to the client
 */
async function notifyClient(clientPhone, message, scope) {
  return sendMessage(clientPhone, message, scope);
}

module.exports = {
  sendMessage,
  sendMessages,
  sendButtonMsg,
  notifyMerchant,
  notifyMerchantText,
  notifyDriver,
  notifyClient,
  getCredentials,
};
