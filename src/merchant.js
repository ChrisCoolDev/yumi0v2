const productsSeed = require('../data/products.json');
const zonesSeed = require('../data/zones.json');
const { isDbEnabled, query, transaction } = require('./db');

let defaultMerchant = null;

function normalizePhone(value = '') {
  return String(value || '').replace(/\D/g, '');
}

function boolEnv(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return String(value).toLowerCase() === 'true';
}

function fallbackMerchant() {
  const driverPhone = normalizePhone(process.env.DELIVERY_PHONE);
  return {
    id: process.env.DEFAULT_MERCHANT_ID || 'default',
    slug: process.env.DEFAULT_MERCHANT_SLUG || 'default',
    name: process.env.MERCHANT_NAME || 'Commerçant',
    description: process.env.MERCHANT_DESCRIPTION || '',
    currency: process.env.CURRENCY || 'FCFA',
    language: process.env.BOT_LANGUAGE || 'fr',
    ownerPhone: normalizePhone(process.env.MERCHANT_PHONE),
    whatsapp: {
      phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
      accessToken: process.env.WHATSAPP_ACCESS_TOKEN || '',
    },
    payment: {
      provider: 'notchpay',
      publicKey: process.env.NOTCHPAY_PUBLIC_KEY || '',
      secretKey: process.env.NOTCHPAY_SECRET_KEY || '',
      webhookHash: process.env.NOTCHPAY_WEBHOOK_HASH || '',
      sandbox: boolEnv(process.env.NOTCHPAY_SANDBOX, true),
    },
    drivers: driverPhone
      ? [{
        name: process.env.DELIVERY_NAME || 'Le livreur',
        phone: driverPhone,
      }]
      : [],
  };
}

function mapMerchantRow(row, payment, whatsapp, drivers) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description || '',
    currency: row.currency,
    language: row.language,
    ownerPhone: normalizePhone(row.owner_phone),
    whatsapp: {
      id: whatsapp?.id || null,
      phoneNumberId: whatsapp?.phone_number_id || process.env.WHATSAPP_PHONE_NUMBER_ID || '',
      accessToken: whatsapp?.access_token || process.env.WHATSAPP_ACCESS_TOKEN || '',
      phone: normalizePhone(whatsapp?.phone),
    },
    payment: {
      id: payment?.id || null,
      provider: payment?.provider || 'notchpay',
      publicKey: payment?.public_key || '',
      secretKey: payment?.secret_key || '',
      webhookHash: payment?.webhook_hash || '',
      sandbox: payment?.sandbox !== false,
    },
    drivers: (drivers || []).map((driver) => ({
      id: driver.id,
      name: driver.name,
      phone: normalizePhone(driver.phone),
    })),
  };
}

function defaultAuthPathForSession(sessionName) {
  if (sessionName === (process.env.DEFAULT_WHATSAPP_SESSION || 'default')) {
    return process.env.WHATSAPP_AUTH_DIR || './auth';
  }
  return `./auth/${sessionName}`;
}

async function loadMerchantBySlug(slug) {
  if (!isDbEnabled()) return fallbackMerchant();

  const merchantResult = await query('SELECT * FROM merchants WHERE slug = $1 LIMIT 1', [slug]);
  const row = merchantResult.rows[0];
  if (!row) return null;

  const [paymentResult, whatsappResult, driversResult] = await Promise.all([
    query('SELECT * FROM merchant_payment_accounts WHERE merchant_id = $1 AND provider = $2 LIMIT 1', [row.id, 'notchpay']),
    query('SELECT * FROM whatsapp_accounts WHERE merchant_id = $1 AND status = $2 ORDER BY created_at ASC LIMIT 1', [row.id, 'active']),
    query('SELECT * FROM merchant_drivers WHERE merchant_id = $1 AND status = $2 ORDER BY created_at ASC', [row.id, 'active']),
  ]);

  return mapMerchantRow(
    row,
    paymentResult.rows[0],
    whatsappResult.rows[0],
    driversResult.rows,
  );
}

async function loadActiveWhatsAppTenants() {
  if (!isDbEnabled()) return [fallbackMerchant()];

  // await ensureDefaultMerchant();

  const result = await query(
    `SELECT
      m.*,
      wa.id AS wa_id,
      wa.session_name AS wa_session_name,
      wa.phone AS wa_phone,
      wa.lid AS wa_lid,
      wa.auth_path AS wa_auth_path,
      wa.phone_number_id AS wa_phone_number_id,
      wa.access_token AS wa_access_token,
      mpa.id AS payment_id,
      mpa.provider AS payment_provider,
      mpa.public_key AS payment_public_key,
      mpa.secret_key AS payment_secret_key,
      mpa.webhook_hash AS payment_webhook_hash,
      mpa.sandbox AS payment_sandbox
    FROM whatsapp_accounts wa
    JOIN merchants m ON m.id = wa.merchant_id
    LEFT JOIN merchant_payment_accounts mpa
      ON mpa.merchant_id = m.id AND mpa.provider = 'notchpay'
    WHERE wa.status = 'active' AND m.status = 'active'
    ORDER BY m.created_at ASC, wa.created_at ASC`,
  );

  if (result.rows.length === 0) return [];

  const merchantIds = [...new Set(result.rows.map((row) => row.id))];
  const driversResult = await query(
    'SELECT * FROM merchant_drivers WHERE merchant_id = ANY($1::uuid[]) AND status = $2 ORDER BY created_at ASC',
    [merchantIds, 'active'],
  );

  const driversByMerchant = new Map();
  for (const driver of driversResult.rows) {
    if (!driversByMerchant.has(driver.merchant_id)) driversByMerchant.set(driver.merchant_id, []);
    driversByMerchant.get(driver.merchant_id).push(driver);
  }

  return result.rows.map((row) => mapMerchantRow(
    row,
    {
      id: row.payment_id,
      provider: row.payment_provider,
      public_key: row.payment_public_key,
      secret_key: row.payment_secret_key,
      webhook_hash: row.payment_webhook_hash,
      sandbox: row.payment_sandbox,
    },
    {
      id: row.wa_id,
      session_name: row.wa_session_name,
      phone: row.wa_phone,
      lid: row.wa_lid,
      auth_path: row.wa_auth_path,
      phone_number_id: row.wa_phone_number_id,
      access_token: row.wa_access_token,
    },
    driversByMerchant.get(row.id) || [],
  ));
}

async function listMerchants() {
  if (!isDbEnabled()) return [fallbackMerchant()];

  // await ensureDefaultMerchant();

  const result = await query(
    `SELECT
      m.*,
      wa.id AS wa_id,
      wa.session_name AS wa_session_name,
      wa.phone AS wa_phone,
      wa.lid AS wa_lid,
      wa.auth_path AS wa_auth_path,
      wa.status AS wa_status,
      wa.phone_number_id AS wa_phone_number_id,
      wa.access_token AS wa_access_token,
      mpa.id AS payment_id,
      mpa.provider AS payment_provider,
      mpa.public_key AS payment_public_key,
      mpa.secret_key AS payment_secret_key,
      mpa.webhook_hash AS payment_webhook_hash,
      mpa.sandbox AS payment_sandbox
    FROM merchants m
    LEFT JOIN whatsapp_accounts wa ON wa.merchant_id = m.id
    LEFT JOIN merchant_payment_accounts mpa
      ON mpa.merchant_id = m.id AND mpa.provider = 'notchpay'
    ORDER BY m.created_at ASC, wa.created_at ASC`,
  );

  if (result.rows.length === 0) return [];

  const merchantIds = [...new Set(result.rows.map((row) => row.id))];
  const driversResult = await query(
    'SELECT * FROM merchant_drivers WHERE merchant_id = ANY($1::uuid[]) AND status = $2 ORDER BY created_at ASC',
    [merchantIds, 'active'],
  );

  const driversByMerchant = new Map();
  for (const driver of driversResult.rows) {
    if (!driversByMerchant.has(driver.merchant_id)) driversByMerchant.set(driver.merchant_id, []);
    driversByMerchant.get(driver.merchant_id).push(driver);
  }

  return result.rows.map((row) => {
    const merchant = mapMerchantRow(
      row,
      {
        id: row.payment_id,
        provider: row.payment_provider,
        public_key: row.payment_public_key,
        secret_key: row.payment_secret_key,
        webhook_hash: row.payment_webhook_hash,
        sandbox: row.payment_sandbox,
      },
      {
        id: row.wa_id,
        session_name: row.wa_session_name,
        phone: row.wa_phone,
        lid: row.wa_lid,
        auth_path: row.wa_auth_path,
        phone_number_id: row.wa_phone_number_id,
        access_token: row.wa_access_token,
      },
      driversByMerchant.get(row.id) || [],
    );
    merchant.status = row.status;
    merchant.whatsapp.status = row.wa_status || null;
    return merchant;
  });
}

async function seedCatalog(client, merchantId) {
  let categoryIndex = 0;
  for (const category of productsSeed.categories || []) {
    categoryIndex++;
    const categoryResult = await client.query(
      `INSERT INTO product_categories (merchant_id, name, name_en, sort_order)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (merchant_id, name)
       DO UPDATE SET name_en = EXCLUDED.name_en, sort_order = EXCLUDED.sort_order, updated_at = NOW()
       RETURNING id`,
      [merchantId, category.name, category.name_en || null, categoryIndex],
    );

    let productIndex = 0;
    for (const product of category.products || []) {
      productIndex++;
      await client.query(
        `INSERT INTO products (
          merchant_id, category_id, product_number, name, name_en, description, price, sort_order
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (merchant_id, product_number)
        DO UPDATE SET
          category_id = EXCLUDED.category_id,
          name = EXCLUDED.name,
          name_en = EXCLUDED.name_en,
          description = EXCLUDED.description,
          price = EXCLUDED.price,
          sort_order = EXCLUDED.sort_order,
          updated_at = NOW()`,
        [
          merchantId,
          categoryResult.rows[0].id,
          product.id,
          product.name,
          product.name_en || null,
          product.description || null,
          product.price,
          productIndex,
        ],
      );
    }
  }
}

async function seedDeliveryZones(client, merchantId) {
  let zoneIndex = 0;
  for (const zone of zonesSeed || []) {
    zoneIndex++;
    await client.query(
      `INSERT INTO delivery_zones (merchant_id, zone_number, name, price, sort_order)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (merchant_id, zone_number)
       DO UPDATE SET name = EXCLUDED.name, price = EXCLUDED.price, sort_order = EXCLUDED.sort_order, updated_at = NOW()`,
      [merchantId, zone.id || zoneIndex, zone.name, zone.price, zoneIndex],
    );
  }
}

async function createMerchant(options) {
  if (!isDbEnabled()) {
    throw new Error('DATABASE_URL est requis pour créer plusieurs commerçants.');
  }

  const slug = String(options.slug || '').trim().toLowerCase();
  if (!slug) throw new Error('--slug est requis');

  const name = String(options.name || slug).trim();
  const sessionName = String(options.sessionName || slug).trim().toLowerCase();
  const authPath = options.authPath || defaultAuthPathForSession(sessionName);
  const driverPhone = normalizePhone(options.driverPhone);

  return transaction(async (client) => {
    const merchantResult = await client.query(
      `INSERT INTO merchants (slug, name, description, currency, language, owner_phone, owner_lid)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (slug)
       DO UPDATE SET
         name = EXCLUDED.name,
         description = EXCLUDED.description,
         currency = EXCLUDED.currency,
         language = EXCLUDED.language,
         owner_phone = EXCLUDED.owner_phone,
         owner_lid = EXCLUDED.owner_lid,
         updated_at = NOW()
       RETURNING *`,
      [
        slug,
        name,
        options.description || '',
        options.currency || process.env.CURRENCY || 'FCFA',
        options.language || process.env.BOT_LANGUAGE || 'fr',
        normalizePhone(options.ownerPhone) || null,
        normalizePhone(options.ownerLid) || null,
      ],
    );

    const merchantId = merchantResult.rows[0].id;

    let whatsappResult = await client.query(
      `UPDATE whatsapp_accounts 
       SET phone_number_id = $1, access_token = COALESCE($2, access_token), updated_at = NOW()
       WHERE merchant_id = $3
       RETURNING *`,
      [options.phoneNumberId || null, options.accessToken || null, merchantId]
    );

    if (whatsappResult.rowCount === 0) {
      whatsappResult = await client.query(
        `INSERT INTO whatsapp_accounts (merchant_id, phone_number_id, access_token)
         VALUES ($1, $2, $3)
         RETURNING *`,
        [merchantId, options.phoneNumberId || null, options.accessToken || null]
      );
    }

    const paymentResult = await client.query(
      `INSERT INTO merchant_payment_accounts (
        merchant_id, provider, public_key, secret_key, webhook_hash, sandbox
       )
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (merchant_id, provider)
       DO UPDATE SET
         public_key = COALESCE(EXCLUDED.public_key, merchant_payment_accounts.public_key),
         secret_key = COALESCE(EXCLUDED.secret_key, merchant_payment_accounts.secret_key),
         webhook_hash = COALESCE(EXCLUDED.webhook_hash, merchant_payment_accounts.webhook_hash),
         sandbox = EXCLUDED.sandbox,
         updated_at = NOW()
       RETURNING *`,
      [
        merchantId,
        'notchpay',
        options.notchpayPublicKey || null,
        options.notchpaySecretKey || null,
        options.notchpayWebhookHash || null,
        options.notchpaySandbox !== false,
      ],
    );

    // Drivers sync
    const driversToSync = Array.isArray(options.drivers) ? options.drivers : [];
    if (driversToSync.length === 0 && driverPhone) {
      driversToSync.push({
        name: options.driverName || 'Le livreur',
        phone: driverPhone,
        lid: options.driverLid,
      });
    }

    if (driversToSync.length > 0) {
      const activePhones = [];
      for (const d of driversToSync) {
        const p = normalizePhone(d.phone);
        if (!p) continue;
        activePhones.push(p);
        await client.query(
          `INSERT INTO merchant_drivers (merchant_id, name, phone, lid, status)
           VALUES ($1, $2, $3, $4, 'active')
           ON CONFLICT (merchant_id, phone)
           DO UPDATE SET name = EXCLUDED.name, lid = EXCLUDED.lid, status = 'active', updated_at = NOW()`,
          [merchantId, d.name || 'Le livreur', p, normalizePhone(d.lid) || null],
        );
      }
      await client.query(
        "UPDATE merchant_drivers SET status = 'inactive', updated_at = NOW() WHERE merchant_id = $1 AND NOT (phone = ANY($2))",
        [merchantId, activePhones],
      );
    }

    await seedCatalog(client, merchantId);
    await seedDeliveryZones(client, merchantId);

    const driversResult = await client.query(
      'SELECT * FROM merchant_drivers WHERE merchant_id = $1 AND status = $2 ORDER BY created_at ASC',
      [merchantId, 'active'],
    );

    return mapMerchantRow(
      merchantResult.rows[0],
      paymentResult.rows[0],
      whatsappResult.rows[0],
      driversResult.rows,
    );
  });
}

async function ensureDefaultMerchant() {
  if (!isDbEnabled()) {
    defaultMerchant = fallbackMerchant();
    return defaultMerchant;
  }

  const fallback = fallbackMerchant();
  const merchant = await transaction(async (client) => {
    const merchantResult = await client.query(
      `INSERT INTO merchants (slug, name, description, currency, language, owner_phone, owner_lid)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (slug)
       DO UPDATE SET
         name = EXCLUDED.name,
         description = EXCLUDED.description,
         currency = EXCLUDED.currency,
         language = EXCLUDED.language,
         owner_phone = EXCLUDED.owner_phone,
         owner_lid = EXCLUDED.owner_lid,
         updated_at = NOW()
       RETURNING *`,
      [
        fallback.slug,
        fallback.name,
        fallback.description || '',
        fallback.currency,
        fallback.language,
        fallback.ownerPhone || null,
        fallback.ownerLid || null,
      ],
    );

    const merchantId = merchantResult.rows[0].id;

    const whatsappResult = await client.query(
      `INSERT INTO whatsapp_accounts (merchant_id, phone_number_id, access_token)
       VALUES ($1, $2, $3)
       ON CONFLICT (phone_number_id)
       DO UPDATE SET
         merchant_id = EXCLUDED.merchant_id,
         access_token = COALESCE(EXCLUDED.access_token, whatsapp_accounts.access_token),
         updated_at = NOW()
       RETURNING *`,
      [
        merchantId,
        fallback.whatsapp.phoneNumberId || 'default_number_id',
        fallback.whatsapp.accessToken || null,
      ],
    );

    const paymentResult = await client.query(
      `INSERT INTO merchant_payment_accounts (
         merchant_id, provider, public_key, secret_key, webhook_hash, sandbox
       )
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (merchant_id, provider)
       DO UPDATE SET
         public_key = EXCLUDED.public_key,
         secret_key = EXCLUDED.secret_key,
         webhook_hash = EXCLUDED.webhook_hash,
         sandbox = EXCLUDED.sandbox,
         updated_at = NOW()
       RETURNING *`,
      [
        merchantId,
        'notchpay',
        fallback.payment.publicKey || null,
        fallback.payment.secretKey || null,
        fallback.payment.webhookHash || null,
        fallback.payment.sandbox,
      ],
    );

    for (const driver of fallback.drivers) {
      await client.query(
        `INSERT INTO merchant_drivers (merchant_id, name, phone, lid, status)
         VALUES ($1, $2, $3, $4, 'active')
         ON CONFLICT (merchant_id, phone)
         DO UPDATE SET name = EXCLUDED.name, lid = EXCLUDED.lid, status = 'active', updated_at = NOW()`,
        [merchantId, driver.name, driver.phone || null, driver.lid || null],
      );
    }

    await seedCatalog(client, merchantId);
    await seedDeliveryZones(client, merchantId);

    const driversResult = await client.query(
      'SELECT * FROM merchant_drivers WHERE merchant_id = $1 AND status = $2 ORDER BY created_at ASC',
      [merchantId, 'active'],
    );

    return mapMerchantRow(
      merchantResult.rows[0],
      paymentResult.rows[0],
      whatsappResult.rows[0],
      driversResult.rows,
    );
  });

  defaultMerchant = merchant;
  console.log(`🏪 Commerçant par défaut prêt: ${merchant.name} (${merchant.slug})`);
  return merchant;
}

async function getDefaultMerchant() {
  if (defaultMerchant) return defaultMerchant;
  if (!isDbEnabled()) {
    defaultMerchant = fallbackMerchant();
    return defaultMerchant;
  }
  return ensureDefaultMerchant();
}

function getCachedDefaultMerchant() {
  return defaultMerchant || fallbackMerchant();
}

function getMerchantKey(merchant) {
  return merchant?.id || 'default';
}

function getConversationKey(merchant, sender) {
  return `${getMerchantKey(merchant)}:${sender}`;
}

async function deleteMerchantBySlug(slug) {
  if (!isDbEnabled()) return false;
  const result = await query('DELETE FROM merchants WHERE slug = $1 RETURNING id', [slug]);
  return result.rowCount > 0;
}

async function updateMerchant(slug, data) {
  if (!isDbEnabled()) return null;

  return transaction(async (client) => {
    // 1. Update merchant basic info
    const merchantResult = await client.query(
      `UPDATE merchants 
       SET slug = $1, name = $2, description = $3, language = $4, currency = $5, owner_phone = $6, owner_lid = $7, updated_at = NOW()
       WHERE slug = $8
       RETURNING *`,
      [
        data.slug,
        data.name, 
        data.description || '', 
        data.language || 'fr', 
        data.currency || 'FCFA', 
        normalizePhone(data.ownerPhone), 
        normalizePhone(data.ownerLid),
        slug
      ]
    );

    const row = merchantResult.rows[0];
    if (!row) throw new Error('Commerçant non trouvé');

    // 2. Update payment account (preserve existing keys if not provided)
    const paymentResult = await client.query(
      `INSERT INTO merchant_payment_accounts (merchant_id, provider, public_key, secret_key, webhook_hash, sandbox)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (merchant_id, provider)
       DO UPDATE SET 
         public_key = CASE WHEN EXCLUDED.public_key = '' OR EXCLUDED.public_key LIKE '••••%' THEN merchant_payment_accounts.public_key ELSE EXCLUDED.public_key END,
         secret_key = CASE WHEN EXCLUDED.secret_key = '' OR EXCLUDED.secret_key LIKE '••••%' THEN merchant_payment_accounts.secret_key ELSE EXCLUDED.secret_key END,
         webhook_hash = CASE WHEN EXCLUDED.webhook_hash = '' OR EXCLUDED.webhook_hash LIKE '••••%' THEN merchant_payment_accounts.webhook_hash ELSE EXCLUDED.webhook_hash END,
         sandbox = EXCLUDED.sandbox, 
         updated_at = NOW()
       RETURNING *`,
      [
        row.id,
        'notchpay',
        data.notchpayPublicKey || '',
        data.notchpaySecretKey || '',
        data.notchpayWebhookHash || '',
        data.notchpaySandbox !== false,
      ],
    );

    // 3. Update WhatsApp account
    const newAccessToken = data.accessToken?.startsWith('••••') ? null : (data.accessToken || null);
    let whatsappResult = await client.query(
      `UPDATE whatsapp_accounts 
       SET phone_number_id = $1, access_token = COALESCE($2, access_token), updated_at = NOW()
       WHERE merchant_id = $3
       RETURNING *`,
      [data.phoneNumberId || null, newAccessToken, row.id]
    );

    if (whatsappResult.rowCount === 0) {
      whatsappResult = await client.query(
        `INSERT INTO whatsapp_accounts (merchant_id, phone_number_id, access_token, status)
         VALUES ($1, $2, $3, 'active')
         RETURNING *`,
        [row.id, data.phoneNumberId || null, data.accessToken || null]
      );
    }

    // 4. Update drivers (mark old ones as inactive, add/update new ones)
    await client.query('UPDATE merchant_drivers SET status = \'inactive\' WHERE merchant_id = $1', [row.id]);
    
    const drivers = [];
    if (data.drivers && Array.isArray(data.drivers)) {
      for (const driver of data.drivers) {
        const dr = await client.query(
          `INSERT INTO merchant_drivers (merchant_id, name, phone, lid, status)
           VALUES ($1, $2, $3, $4, 'active')
           ON CONFLICT (merchant_id, phone)
           DO UPDATE SET name = EXCLUDED.name, lid = EXCLUDED.lid, status = 'active', updated_at = NOW()
           RETURNING *`,
          [row.id, driver.name, normalizePhone(driver.phone), normalizePhone(driver.lid)],
        );
        drivers.push(dr.rows[0]);
      }
    }

    return mapMerchantRow(row, paymentResult.rows[0], whatsappResult.rows[0], drivers);
  });
}


module.exports = {
  createMerchant,
  deleteMerchantBySlug,
  ensureDefaultMerchant,
  getCachedDefaultMerchant,
  getConversationKey,
  getDefaultMerchant,
  getMerchantKey,
  listMerchants,
  loadActiveWhatsAppTenants,
  loadMerchantBySlug,
  normalizePhone,
  updateMerchant,
};
