/**
 * Delivery Tracking Module
 * Manages delivery statuses and driver interactions.
 */

const { isDbEnabled, query } = require('./db');
const { getCachedDefaultMerchant, getMerchantKey, normalizePhone } = require('./merchant');

// Delivery statuses
const STATUS = {
  PENDING: 'pending',
  PREPARING: 'preparing',
  READY: 'ready',
  ASSIGNED: 'assigned',
  EN_ROUTE: 'en_route',
  ARRIVED: 'arrived',
  DELIVERED: 'delivered',
  PROBLEM: 'problem',
};

// Active deliveries: merchantId:orderNumber → delivery info
const deliveries = new Map();

// Driver's current active delivery (merchantId:driverJid → orderNumber)
const driverActiveOrder = new Map();

function resolveMerchant(scope) {
  if (scope?.merchant) return scope.merchant;
  if (scope?.id || scope?.slug) return scope;
  if (scope?.merchantId) return { id: scope.merchantId };
  return getCachedDefaultMerchant();
}

function deliveryKey(merchant, orderNumber) {
  return `${getMerchantKey(merchant)}:${normalizeOrderRef(orderNumber)}`;
}

function driverKey(merchant, driverJid) {
  return `${getMerchantKey(merchant)}:${driverJid}`;
}

function normalizeOrderRef(orderNumber) {
  if (!orderNumber) return null;
  const upper = String(orderNumber).trim().toUpperCase();
  if (upper.startsWith('CMD-')) return upper;
  return `CMD-${upper}`;
}

/**
 * Get all active deliveries
 */
function getAllDeliveries(scope) {
  const merchant = resolveMerchant(scope);
  const prefix = `${getMerchantKey(merchant)}:`;
  return Array.from(deliveries.entries())
    .filter(([key]) => key.startsWith(prefix))
    .map(([, delivery]) => delivery);
}

/**
 * Register a new delivery for tracking
 */
async function registerDelivery(order) {
  const merchant = order.merchant || { id: order.merchantId };
  const key = deliveryKey(merchant, order.orderNumber);
  if (deliveries.has(key)) {
    return deliveries.get(key);
  }

  const delivery = {
    merchantId: getMerchantKey(merchant),
    merchant: order.merchant || merchant,
    orderId: order.dbId || null,
    orderNumber: order.orderNumber,
    clientJid: order.sender,
    clientKey: order.orderKey,
    clientName: order.customerName || 'Client',
    clientPhone: order.customerPhone,
    address: order.customerAddress,
    items: order.items,
    deliveryFee: order.deliveryFee || 0,
    total: order.items.reduce((sum, item) => sum + item.price * item.quantity, 0) + (order.deliveryFee || 0),
    paymentMethod: order.paymentMethod,
    status: STATUS.PREPARING,
    driverName: null,
    driverPhone: null,
    driverJid: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  deliveries.set(key, delivery);
  await persistDelivery(delivery);

  console.log(`📦 Livraison enregistrée: ${order.orderNumber}`);
  return delivery;
}

/**
 * Get delivery by order number
 */
function getDelivery(scopeOrOrderNumber, maybeOrderNumber) {
  const hasScope = maybeOrderNumber !== undefined;
  const merchant = hasScope ? resolveMerchant(scopeOrOrderNumber) : getCachedDefaultMerchant();
  const orderNumber = hasScope ? maybeOrderNumber : scopeOrOrderNumber;
  return deliveries.get(deliveryKey(merchant, orderNumber)) || null;
}

/**
 * Get all active deliveries for a driver
 */
function getDriverDeliveries(driverJid, scope) {
  const merchant = resolveMerchant(scope);
  return getAllDeliveries(merchant).filter(
    (delivery) => delivery.driverJid === driverJid && delivery.status !== STATUS.DELIVERED,
  );
}

/**
 * Get the driver's current active delivery (most recent undelivered)
 */
function getDriverCurrentDelivery(driverJid, scope) {
  const merchant = resolveMerchant(scope);
  const activeNum = driverActiveOrder.get(driverKey(merchant, driverJid));
  if (activeNum) {
    const delivery = getDelivery(merchant, activeNum);
    if (delivery && delivery.status !== STATUS.DELIVERED) {
      return delivery;
    }
  }

  const driverDeliveries = getDriverDeliveries(driverJid, merchant);
  if (driverDeliveries.length > 0) {
    return driverDeliveries[driverDeliveries.length - 1];
  }

  return null;
}

async function loadActiveDeliveries(scope) {
  const merchant = resolveMerchant(scope);
  if (!isDbEnabled()) return [];

  const result = await query(
    `SELECT *
     FROM deliveries
     WHERE merchant_id = $1 AND status <> $2
     ORDER BY created_at ASC`,
    [getMerchantKey(merchant), STATUS.DELIVERED],
  );

  for (const row of result.rows) {
    const delivery = {
      merchantId: row.merchant_id,
      merchant,
      orderId: row.order_id,
      orderNumber: row.order_number,
      clientJid: row.client_jid,
      clientName: row.client_name,
      clientPhone: row.client_phone,
      address: row.address,
      items: row.items || [],
      deliveryFee: row.delivery_fee || 0,
      total: row.total || 0,
      paymentMethod: row.payment_method,
      status: row.status,
      driverName: row.driver_name,
      driverPhone: row.driver_phone,
      driverJid: row.driver_jid,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
    deliveries.set(deliveryKey(merchant, delivery.orderNumber), delivery);
    if (delivery.driverJid) driverActiveOrder.set(driverKey(merchant, delivery.driverJid), delivery.orderNumber);
  }

  if (result.rows.length > 0) {
    console.log(`📦 ${result.rows.length} livraison(s) active(s) rechargée(s).`);
  }
  return getAllDeliveries(merchant);
}

/**
 * Assign a driver to a delivery
 */
async function assignDriver(scope, orderNumber, driverName, driverPhone, driverJid) {
  const merchant = resolveMerchant(scope);
  const delivery = getDelivery(merchant, orderNumber);
  if (!delivery) return null;

  delivery.driverName = driverName;
  delivery.driverPhone = normalizePhone(driverPhone);
  delivery.driverJid = driverJid;
  delivery.status = STATUS.ASSIGNED;
  delivery.updatedAt = new Date();

  if (driverJid) driverActiveOrder.set(driverKey(merchant, driverJid), delivery.orderNumber);
  await persistDelivery(delivery);

  return delivery;
}

/**
 * Update delivery status
 */
async function updateDeliveryStatus(scope, orderNumber, newStatus) {
  const merchant = resolveMerchant(scope);
  const delivery = getDelivery(merchant, orderNumber);
  if (!delivery) return null;

  delivery.status = newStatus;
  delivery.updatedAt = new Date();

  if (newStatus === STATUS.DELIVERED && delivery.driverJid) {
    driverActiveOrder.delete(driverKey(merchant, delivery.driverJid));
  }

  await persistDelivery(delivery);
  return delivery;
}

/**
 * Get client-friendly status message
 */
function getClientStatusMessage(delivery) {
  const driverName = delivery.driverName || 'Le livreur';

  switch (delivery.status) {
    case STATUS.PENDING:
      return `Ta commande #${delivery.orderNumber} est validée ! Nous l'avons reçue.`;

    case STATUS.PREPARING:
      return `Ta commande #${delivery.orderNumber} est en cours de préparation !`;

    case STATUS.READY:
      return `Ta commande est prête ! Nous la passons au livreur.`;

    case STATUS.ASSIGNED:
      return `${driverName} a été assigné à ta livraison. On te tient au courant :)`;

    case STATUS.EN_ROUTE:
      return `Le livreur a récupéré ta commande et est en route vers toi !`;

    case STATUS.ARRIVED:
      return `Le livreur est arrivé ! Merci de sortir récupérer ton paquet.`;

    case STATUS.DELIVERED:
      return `C'est livré ! Bon appétit :)`;

    case STATUS.PROBLEM:
      return `Il y a un souci avec ta livraison. Un responsable va te contacter rapidement.`;

    default:
      return `Statut de ta commande mis à jour.`;
  }
}

/**
 * Format delivery info for the driver
 */
function formatDeliveryForDriver(delivery) {
  const items = delivery.items
    .map((i) => `${i.quantity}x ${i.name}`)
    .join(', ');

  let msg = `Commande #${delivery.orderNumber}\n`;
  msg += `${items}\n`;
  msg += `${delivery.total.toLocaleString('fr-FR')} FCFA`;

  if (delivery.paymentMethod === 'cash') {
    msg += ` - espèces a la livraison`;
  } else {
    msg += ` - déjà payé`;
  }

  msg += `\n\n${delivery.address}`;

  if (delivery.clientPhone) {
    msg += `\nClient : ${delivery.clientPhone}`;
  }

  msg += `\n\nRéponds "pris" quand tu pars, "la" sur place, "livre" une fois terminé.`;

  return msg;
}

/**
 * Handle a driver command
 * Returns { response, clientNotification, delivery }
 */
async function handleDriverCommand(driverJid, text, scope) {
  const merchant = resolveMerchant(scope);
  const trimmed = text.trim().toLowerCase();
  const parts = trimmed.split(/\s+/);
  const command = parts[0];
  const orderRef = parts[1] || null;

  if (command === 'liste' || command === 'list') {
    const active = getDriverDeliveries(driverJid, merchant);
    if (active.length === 0) {
      return { response: 'Aucune livraison en cours.' };
    }

    let msg = `Tes livraisons en cours :\n\n`;
    for (const d of active) {
      const items = d.items.map((i) => `${i.quantity}x ${i.name}`).join(', ');
      msg += `#${d.orderNumber} - ${items} - ${d.address} (${d.status})\n`;
    }
    return { response: msg };
  }

  let delivery;
  if (orderRef) {
    delivery = getDelivery(merchant, orderRef);
    if (!delivery) {
      return { response: `Commande #${orderRef} introuvable.` };
    }
  } else {
    delivery = getDriverCurrentDelivery(driverJid, merchant);
    if (!delivery) {
      return { response: `Aucune livraison active. Attends une nouvelle commande.` };
    }
  }

  switch (command) {
    case 'pris':
    case 'go':
    case 'parti':
      await updateDeliveryStatus(merchant, delivery.orderNumber, STATUS.EN_ROUTE);
      driverActiveOrder.set(driverKey(merchant, driverJid), delivery.orderNumber);
      return {
        response: `C'est noté ! En route pour #${delivery.orderNumber}.`,
        clientNotification: getClientStatusMessage(delivery),
        delivery,
      };

    case 'arrivé':
    case 'arrive':
    case 'ici':
    case 'la':
      await updateDeliveryStatus(merchant, delivery.orderNumber, STATUS.ARRIVED);
      return {
        response: `OK, le client est prévenu que tu es là.`,
        clientNotification: getClientStatusMessage(delivery),
        delivery,
      };

    case 'livré':
    case 'livre':
    case 'done':
    case 'fait':
      await updateDeliveryStatus(merchant, delivery.orderNumber, STATUS.DELIVERED);
      return {
        response: `Livraison #${delivery.orderNumber} terminée, bien joué !`,
        clientNotification: getClientStatusMessage(delivery),
        delivery,
        notifyMerchant: true,
      };

    case 'problème':
    case 'probleme':
    case 'souci':
    case 'pb':
      await updateDeliveryStatus(merchant, delivery.orderNumber, STATUS.PROBLEM);
      return {
        response: `Signalement envoyé au commerçant pour #${delivery.orderNumber}.`,
        clientNotification: getClientStatusMessage(delivery),
        delivery,
        notifyMerchant: true,
      };

    default:
      return {
        response: `Commande non reconnue. Utilise : pris, arrivé, livré, problème, ou liste.`,
      };
  }
}

/**
 * Check if a message sender is one of the merchant's configured drivers
 */
function isDriver(senderJid, scope) {
  const merchant = resolveMerchant(scope);
  const drivers = merchant.drivers || [];
  return drivers.some((driver) =>
    (driver.phone && senderJid.includes(driver.phone)) ||
    (driver.lid && senderJid.includes(driver.lid)));
}

/**
 * Check if a message sender is the configured merchant owner
 */
function isMerchant(senderJid, scope) {
  const merchant = resolveMerchant(scope);
  if (!merchant.ownerPhone && !merchant.ownerLid) return false;
  return (merchant.ownerPhone && senderJid.includes(merchant.ownerPhone)) ||
    (merchant.ownerLid && senderJid.includes(merchant.ownerLid));
}

async function persistDelivery(delivery) {
  if (!isDbEnabled() || delivery.merchantId === 'default') return delivery;

  await query(
    `INSERT INTO deliveries (
      merchant_id, order_id, order_number, client_jid, client_name, client_phone,
      address, items, delivery_fee, total, payment_method, status,
      driver_name, driver_phone, driver_jid
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14, $15)
    ON CONFLICT (merchant_id, order_number)
    DO UPDATE SET
      order_id = EXCLUDED.order_id,
      client_name = EXCLUDED.client_name,
      client_phone = EXCLUDED.client_phone,
      address = EXCLUDED.address,
      items = EXCLUDED.items,
      delivery_fee = EXCLUDED.delivery_fee,
      total = EXCLUDED.total,
      payment_method = EXCLUDED.payment_method,
      status = EXCLUDED.status,
      driver_name = EXCLUDED.driver_name,
      driver_phone = EXCLUDED.driver_phone,
      driver_jid = EXCLUDED.driver_jid,
      updated_at = NOW()`,
    [
      delivery.merchantId,
      delivery.orderId,
      delivery.orderNumber,
      delivery.clientJid,
      delivery.clientName,
      delivery.clientPhone,
      delivery.address,
      JSON.stringify(delivery.items || []),
      delivery.deliveryFee || 0,
      delivery.total || 0,
      delivery.paymentMethod,
      delivery.status,
      delivery.driverName,
      delivery.driverPhone,
      delivery.driverJid,
    ],
  );

  return delivery;
}

module.exports = {
  STATUS,
  registerDelivery,
  getDelivery,
  getAllDeliveries,
  assignDriver,
  updateDeliveryStatus,
  getClientStatusMessage,
  formatDeliveryForDriver,
  handleDriverCommand,
  getDriverDeliveries,
  loadActiveDeliveries,
  isDriver,
  isMerchant,
};
