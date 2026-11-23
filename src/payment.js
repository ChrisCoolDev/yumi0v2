/**
 * NotchPay Payment Module
 * Handles payment initialization and processing via Mobile Money (MTN MoMo / Orange Money)
 */

const NOTCHPAY_BASE_URL = 'https://api.notchpay.co';
const NOTCHPAY_PUBLIC_KEY = process.env.NOTCHPAY_PUBLIC_KEY || '';
const NOTCHPAY_SECRET_KEY = process.env.NOTCHPAY_SECRET_KEY || '';
const NOTCHPAY_SANDBOX = (process.env.NOTCHPAY_SANDBOX || 'true') === 'true';

function getPaymentConfig(merchant) {
  return {
    publicKey: merchant?.payment?.publicKey || NOTCHPAY_PUBLIC_KEY,
    secretKey: merchant?.payment?.secretKey || NOTCHPAY_SECRET_KEY,
    sandbox: merchant?.payment?.sandbox ?? NOTCHPAY_SANDBOX,
  };
}

/**
 * Build NotchPay authorization headers
 * - Authorization: PUBLIC_KEY (required)
 * - X-Grant: SECRET_KEY (for sensitive operations)
 */
function getAuthHeaders(merchant) {
  const config = getPaymentConfig(merchant);
  const headers = {
    'Content-Type': 'application/json',
    'Authorization': config.publicKey,
  };
  if (config.secretKey) {
    headers['X-Grant'] = config.secretKey;
  }
  return headers;
}

if (!NOTCHPAY_PUBLIC_KEY) {
  console.warn('⚠️ NOTCHPAY_PUBLIC_KEY non configurée dans .env (doit commencer par pk_test. ou pk_live.)');
} else if (NOTCHPAY_PUBLIC_KEY.startsWith('sk_')) {
  console.error('❌ ERREUR: NOTCHPAY_PUBLIC_KEY contient une clé SECRÈTE (sk_). Utilisez la clé PUBLIQUE (pk_test. ou pk_live.)');
} else {
  console.log(`💳 NotchPay configuré (${NOTCHPAY_SANDBOX ? 'SANDBOX' : 'PRODUCTION'})`);
}

/**
 * Initialize a payment session on NotchPay
 *
 * @param {object} params
 * @param {number} params.amount - Amount in XAF (FCFA)
 * @param {string} params.reference - Unique order reference
 * @param {string} params.description - Payment description
 * @param {string} params.email - Customer email (optional, can use placeholder)
 * @param {string} params.phone - Customer phone number
 * @returns {object} { success, reference, authorization_url, error }
 */
async function initializePayment({ amount, reference, description, email, phone }, merchant) {
  const url = `${NOTCHPAY_BASE_URL}/payments`;
  const config = getPaymentConfig(merchant);

  console.log(`💳 Initialisation paiement NotchPay: ${amount} XAF (ref: ${reference})`);

  if (!config.publicKey) {
    return { success: false, error: 'Clé publique NotchPay manquante' };
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: getAuthHeaders(merchant),
      body: JSON.stringify({
        amount,
        currency: 'XAF',
        reference,
        description: description || `Commande ${reference}`,
        email: email || `client_${phone}@whatsapp.local`,
        phone,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error('❌ NotchPay init error:', data);
      return { success: false, error: data.message || 'Erreur initialisation paiement' };
    }

    console.log(`✅ Paiement initialisé (ref: ${data.transaction?.reference || reference})`);

    return {
      success: true,
      reference: data.transaction?.reference || reference,
      authorization_url: data.authorization_url || null,
    };
  } catch (error) {
    console.error('❌ NotchPay init exception:', error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Process payment with a specific Mobile Money channel
 *
 * @param {string} paymentReference - Reference from initializePayment
 * @param {string} channel - 'cm.mtn' or 'cm.orange'
 * @param {string} phone - Customer phone number (format: 237XXXXXXXXX)
 * @returns {object} { success, status, error }
 */
async function processPayment(paymentReference, channel, phone, merchant) {
  const url = `${NOTCHPAY_BASE_URL}/payments/${paymentReference}`;

  console.log(`📱 Traitement paiement ${channel} pour ${phone}...`);

  try {
    const response = await fetch(url, {
      method: 'PUT',
      headers: getAuthHeaders(merchant),
      body: JSON.stringify({
        channel,
        data: {
          phone,
        },
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error('❌ NotchPay process error:', data);
      return { success: false, error: data.message || 'Erreur traitement paiement' };
    }

    console.log(`✅ Paiement en cours de traitement (statut: ${data.transaction?.status})`);

    return {
      success: true,
      status: data.transaction?.status || 'pending',
    };
  } catch (error) {
    console.error('❌ NotchPay process exception:', error.message);
    return { success: false, error: error.message };
  }
}

/**
 * Check payment status (polling fallback if webhook unavailable)
 *
 * @param {string} paymentReference
 * @returns {object} { success, status, error }
 */
async function checkPaymentStatus(paymentReference, merchant) {
  const url = `${NOTCHPAY_BASE_URL}/payments/${paymentReference}`;

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: getAuthHeaders(merchant),
    });

    const data = await response.json();

    if (!response.ok) {
      return { success: false, error: data.message || 'Erreur vérification paiement' };
    }

    return {
      success: true,
      status: data.transaction?.status || 'unknown',
      amount: data.transaction?.amount,
      currency: data.transaction?.currency,
    };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

/**
 * Map payment method choice to NotchPay channel code
 */
function getChannelCode(method) {
  const channels = {
    mtn: 'cm.mtn',
    orange: 'cm.orange',
  };
  return channels[method] || null;
}

/**
 * Format a Cameroon phone number to international format
 * Accepts: 6XXXXXXXX, 06XXXXXXXX, 237XXXXXXXXX, +237XXXXXXXXX
 */
function formatPhoneNumber(phone) {
  // Remove spaces, dashes, and plus sign
  let cleaned = phone.replace(/[\s\-\+]/g, '');

  // Remove leading 0
  if (cleaned.startsWith('0')) {
    cleaned = cleaned.substring(1);
  }

  // Add country code if missing
  if (!cleaned.startsWith('237')) {
    cleaned = '237' + cleaned;
  }

  return cleaned;
}

module.exports = {
  initializePayment,
  processPayment,
  checkPaymentStatus,
  getChannelCode,
  getPaymentConfig,
  formatPhoneNumber,
};
