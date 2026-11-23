const { findProductById, formatPrice } = require('./catalog');
const { isDbEnabled, query, transaction } = require('./db');
const { getCachedDefaultMerchant, getConversationKey, getMerchantKey } = require('./merchant');

// Draft orders keyed by merchant + sender JID
const orders = new Map();

// Order counter for generating order numbers
let orderCounter = Math.floor(Date.now() / 1000) % 10000;

function resolveContext(scopeOrSender) {
  if (typeof scopeOrSender === 'string') {
    const merchant = getCachedDefaultMerchant();
    return {
      merchant,
      merchantId: getMerchantKey(merchant),
      sender: scopeOrSender,
      key: getConversationKey(merchant, scopeOrSender),
    };
  }

  const merchant = scopeOrSender?.merchant || getCachedDefaultMerchant();
  const sender = scopeOrSender?.sender || scopeOrSender?.customerJid || scopeOrSender?.clientJid;
  return {
    merchant,
    merchantId: getMerchantKey(merchant),
    sender,
    key: scopeOrSender?.orderKey || scopeOrSender?.userKey || getConversationKey(merchant, sender),
  };
}

/**
 * Get or create an order for a user
 */
function getOrCreateOrder(scopeOrSender) {
  const context = resolveContext(scopeOrSender);
  if (!orders.has(context.key)) {
    orders.set(context.key, {
      merchantId: context.merchantId,
      merchant: context.merchant,
      orderKey: context.key,
      sender: context.sender,
      dbId: null,
      orderNumber: null,
      items: [],
      status: 'pending', // pending → awaiting_payment → paid / cash_on_delivery → notified
      paymentMethod: null, // 'mtn', 'orange', 'cash'
      paymentReference: null,
      customerName: null,
      customerPhone: null,
      customerAddress: null,
      deliveryFee: 0,
      createdAt: new Date(),
    });
  }
  return orders.get(context.key);
}

/**
 * Generate a unique order number
 */
function generateOrderNumber() {
  orderCounter++;
  return `CMD-${orderCounter}`;
}

/**
 * Add an item to a user's order
 */
async function addItem(scopeOrSender, productId, quantity = 1) {
  const context = resolveContext(scopeOrSender);
  const order = getOrCreateOrder(scopeOrSender);
  const product = await findProductById(context, productId);

  if (!product) {
    return { success: false, message: `❌ Produit #${productId} introuvable.` };
  }

  // Check if product already in cart
  const existingItem = order.items.find((item) => item.productId === productId);

  if (existingItem) {
    existingItem.quantity += quantity;
  } else {
    order.items.push({
      productId: product.id,
      name: product.name,
      name_en: product.name_en,
      price: product.price,
      quantity,
    });
  }

  const total = calculateTotal(order);

  return {
    success: true,
    message: `✅ ${quantity}x *${product.name}* ajouté(s) au panier.\n💰 Total actuel : ${formatPrice(total)}`,
  };
}

/**
 * Remove an item from a user's order
 */
async function removeItem(scopeOrSender, productId) {
  const order = getOrCreateOrder(scopeOrSender);
  const index = order.items.findIndex((item) => item.productId === productId);

  if (index === -1) {
    return { success: false, message: '❌ Ce produit n\'est pas dans votre panier.' };
  }

  const removed = order.items.splice(index, 1)[0];
  const total = calculateTotal(order);

  return {
    success: true,
    message: `🗑️ *${removed.name}* retiré du panier.\n💰 Total actuel : ${formatPrice(total)}`,
  };
}

/**
 * Calculate total price of an order
 */
function calculateTotal(order) {
  return order.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

/**
 * Get a formatted order summary for WhatsApp
 */
function getOrderSummary(order) {
  if (order.items.length === 0) {
    return '🛒 Votre panier est vide.\n\n📋 Tapez *#catalogue* pour voir nos produits !';
  }

  let text = `╔══════════════════════════════════╗\n`;
  text += `║   🛒 *VOTRE PANIER*              ║\n`;
  text += `╚══════════════════════════════════╝\n\n`;

  for (const item of order.items) {
    const subtotal = item.price * item.quantity;
    text += `  ${item.quantity}x *${item.name}*\n`;
    text += `     ${formatPrice(item.price)} × ${item.quantity} = ${formatPrice(subtotal)}\n\n`;
  }

  const total = calculateTotal(order);
  text += `${'═'.repeat(34)}\n`;
  text += `  💰 *TOTAL : ${formatPrice(total)}*\n\n`;
  text += `✅ Pour commander, dites _"Je confirme ma commande"_\n`;
  text += `🗑️ Pour vider le panier : *#vider*`;

  return text;
}

/**
 * Finalize an order — assign order number and set status
 */
async function finalizeOrder(scopeOrSender, paymentMethod, customerPhone, customerAddress, customerName, deliveryFee = 0) {
  const order = getOrCreateOrder(scopeOrSender);
  order.deliveryFee = deliveryFee;

  if (!order.orderNumber) order.orderNumber = generateOrderNumber();
  order.paymentMethod = paymentMethod;
  order.customerPhone = customerPhone || null;
  order.customerAddress = customerAddress || null;
  order.customerName = customerName || null;

  if (paymentMethod === 'cash') {
    order.status = 'cash_on_delivery';
  } else {
    order.status = 'awaiting_payment';
  }

  await persistOrder(order);
  return order;
}

/**
 * Update order status
 */
async function updateOrderStatus(scopeOrOrder, status) {
  const order = scopeOrOrder?.orderNumber ? scopeOrOrder : orders.get(resolveContext(scopeOrOrder).key);
  if (order) {
    order.status = status;
    if (isDbEnabled() && order.dbId && order.merchantId !== 'default') {
      await query('UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2', [status, order.dbId]);
      if (order.paymentReference) {
        await query(
          'UPDATE payments SET status = $1, updated_at = NOW() WHERE provider = $2 AND provider_reference = $3',
          [status === 'paid' ? 'complete' : status, 'notchpay', order.paymentReference],
        );
      }
    }
  }
  return order;
}

/**
 * Set payment reference on an order
 */
async function setPaymentReference(scopeOrOrder, reference) {
  const order = scopeOrOrder?.orderNumber ? scopeOrOrder : orders.get(resolveContext(scopeOrOrder).key);
  if (order) {
    order.paymentReference = reference;
    if (isDbEnabled() && order.dbId && order.merchantId !== 'default') {
      await query(
        'UPDATE orders SET payment_reference = $1, updated_at = NOW() WHERE id = $2',
        [reference, order.dbId],
      );
      await query(
        `INSERT INTO payments (
          merchant_id, order_id, provider, provider_reference, method, amount, currency, status
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (provider, provider_reference)
        DO UPDATE SET
          order_id = EXCLUDED.order_id,
          method = EXCLUDED.method,
          amount = EXCLUDED.amount,
          status = EXCLUDED.status,
          updated_at = NOW()`,
        [
          order.merchantId,
          order.dbId,
          'notchpay',
          reference,
          order.paymentMethod,
          calculateTotal(order) + (order.deliveryFee || 0),
          'XAF',
          'pending',
        ],
      );
    }
  }
  return order;
}

/**
 * Find an order by its payment reference (for webhook processing)
 */
async function getOrderByPaymentRef(reference) {
  for (const order of orders.values()) {
    if (order.paymentReference === reference) {
      return order;
    }
  }

  if (!isDbEnabled()) return null;

  const result = await query(
    `SELECT o.*, m.slug AS merchant_slug, m.name AS merchant_name, m.currency, m.language,
      m.owner_phone, m.owner_lid,
      mpa.public_key AS payment_public_key,
      mpa.secret_key AS payment_secret_key,
      mpa.webhook_hash AS payment_webhook_hash,
      mpa.sandbox AS payment_sandbox
     FROM orders o
     JOIN merchants m ON m.id = o.merchant_id
     LEFT JOIN merchant_payment_accounts mpa ON mpa.merchant_id = m.id AND mpa.provider = 'notchpay'
     WHERE o.payment_reference = $1
     LIMIT 1`,
    [reference],
  );

  const row = result.rows[0];
  if (!row) return null;

  const itemsResult = await query(
    'SELECT product_number, name, name_en, price, quantity FROM order_items WHERE order_id = $1 ORDER BY created_at ASC',
    [row.id],
  );

  const order = {
    merchantId: row.merchant_id,
    merchant: {
      id: row.merchant_id,
      slug: row.merchant_slug,
      name: row.merchant_name,
      currency: row.currency,
      language: row.language,
      ownerPhone: row.owner_phone,
      ownerLid: row.owner_lid,
      payment: {
        provider: 'notchpay',
        publicKey: row.payment_public_key || '',
        secretKey: row.payment_secret_key || '',
        webhookHash: row.payment_webhook_hash || '',
        sandbox: row.payment_sandbox !== false,
      },
    },
    orderKey: `${row.merchant_id}:${row.customer_jid}`,
    sender: row.customer_jid,
    dbId: row.id,
    orderNumber: row.order_number,
    items: itemsResult.rows.map((item) => ({
      productId: item.product_number,
      name: item.name,
      name_en: item.name_en,
      price: item.price,
      quantity: item.quantity,
    })),
    status: row.status,
    paymentMethod: row.payment_method,
    paymentReference: row.payment_reference,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    customerAddress: row.customer_address,
    deliveryFee: row.delivery_fee,
    createdAt: row.created_at,
  };

  orders.set(order.orderKey, order);
  return order;
}

async function persistOrder(order) {
  if (!isDbEnabled() || order.merchantId === 'default') return order;

  const subtotal = calculateTotal(order);
  const total = subtotal + (order.deliveryFee || 0);

  return transaction(async (client) => {
    const result = await client.query(
      `INSERT INTO orders (
        merchant_id, order_number, customer_jid, customer_name, customer_phone,
        customer_address, status, payment_method, payment_reference, delivery_fee, subtotal, total
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      ON CONFLICT (merchant_id, order_number)
      DO UPDATE SET
        customer_name = EXCLUDED.customer_name,
        customer_phone = EXCLUDED.customer_phone,
        customer_address = EXCLUDED.customer_address,
        status = EXCLUDED.status,
        payment_method = EXCLUDED.payment_method,
        payment_reference = EXCLUDED.payment_reference,
        delivery_fee = EXCLUDED.delivery_fee,
        subtotal = EXCLUDED.subtotal,
        total = EXCLUDED.total,
        updated_at = NOW()
      RETURNING id`,
      [
        order.merchantId,
        order.orderNumber,
        order.sender,
        order.customerName,
        order.customerPhone,
        order.customerAddress,
        order.status,
        order.paymentMethod,
        order.paymentReference,
        order.deliveryFee || 0,
        subtotal,
        total,
      ],
    );

    order.dbId = result.rows[0].id;

    await client.query('DELETE FROM order_items WHERE order_id = $1', [order.dbId]);
    for (const item of order.items) {
      await client.query(
        `INSERT INTO order_items (order_id, product_number, name, name_en, price, quantity, subtotal)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          order.dbId,
          item.productId,
          item.name,
          item.name_en || null,
          item.price,
          item.quantity,
          item.price * item.quantity,
        ],
      );
    }

    return order;
  });
}

/**
 * Clear a user's order
 */
function clearOrder(scopeOrSender) {
  orders.delete(resolveContext(scopeOrSender).key);
}

module.exports = {
  getOrCreateOrder,
  addItem,
  removeItem,
  calculateTotal,
  getOrderSummary,
  finalizeOrder,
  updateOrderStatus,
  setPaymentReference,
  getOrderByPaymentRef,
  clearOrder,
};
