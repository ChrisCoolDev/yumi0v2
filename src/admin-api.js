const crypto = require('crypto');
const express = require('express');
const fs = require('fs');
const { listMerchants, createMerchant, updateMerchant, loadMerchantBySlug, deleteMerchantBySlug, getMerchantKey } = require('./merchant');
const { 
  getMerchantCatalog, 
  saveCategory, 
  deleteCategory, 
  saveProduct, 
  deleteProduct 
} = require('./catalog-admin');
const { getMerchantZones, saveZone, deleteZone } = require('./zones-admin');

const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
console.log(`[AdminAPI] Admin API: ${ADMIN_TOKEN ? 'enabled' : 'disabled'}`);

function isAdminEnabled() {
  return Boolean(ADMIN_TOKEN);
}

function timingSafeStringEqual(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function parseCookies(str) {
  return (str || '')
    .split(';')
    .reduce((acc, part) => {
      const [key, value] = part.split('=').map(s => s.trim());
      if (key) acc[key] = decodeURIComponent(value || '');
      return acc;
    }, {});
}

function apiAuth(req, res, next) {
  if (!isAdminEnabled()) {
    return res.status(503).json({ error: 'L\'interface d\'administration est désactivée' });
  }

  const cookies = parseCookies(req.headers.cookie);
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  // Only accept Bearer header or httpOnly cookie — no query string
  const token = bearer || cookies.admin_token;

  if (!token || !timingSafeStringEqual(token, ADMIN_TOKEN)) {
    return res.status(401).json({ error: 'Accès non autorisé' });
  }
  next();
}

// ─── Input validation helpers ────────────────────────────────────────────────

function validateSlug(slug) {
  if (!slug || typeof slug !== 'string') return 'Le slug est requis';
  const clean = slug.trim().toLowerCase();
  if (clean.length < 2 || clean.length > 60) return 'Le slug doit faire entre 2 et 60 caractères';
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(clean)) return 'Le slug ne doit contenir que des lettres, chiffres et tirets';
  return null;
}

function validateMerchantInput(data) {
  const errors = [];
  
  const slugError = validateSlug(data.slug);
  if (slugError) errors.push(slugError);
  
  if (!data.name || String(data.name).trim().length < 2) {
    errors.push('Le nom commercial est requis (min 2 caractères)');
  }
  if (data.name && String(data.name).length > 100) {
    errors.push('Le nom commercial ne doit pas dépasser 100 caractères');
  }
  if (data.description && String(data.description).length > 500) {
    errors.push('La description ne doit pas dépasser 500 caractères');
  }
  // International phone: at least 7 digits, max 15 (ITU E.164)
  if (data.ownerPhone) {
    const phone = String(data.ownerPhone).replace(/\D/g, '');
    if (phone.length < 7 || phone.length > 15) {
      errors.push('Le numéro de téléphone doit contenir entre 7 et 15 chiffres');
    }
  }
  // Validate drivers
  if (data.drivers && Array.isArray(data.drivers)) {
    for (const driver of data.drivers) {
      if (driver.phone) {
        const dPhone = String(driver.phone).replace(/\D/g, '');
        if (dPhone.length < 7 || dPhone.length > 15) {
          errors.push(`Numéro livreur invalide: ${driver.phone}`);
        }
      }
    }
  }
  
  return errors.length > 0 ? errors.join('. ') : null;
}

function validateProductInput(data) {
  const errors = [];
  if (!data.name || String(data.name).trim().length < 1) {
    errors.push('Le nom du produit est requis');
  }
  if (data.price !== undefined && data.price !== null) {
    const price = Number(data.price);
    if (isNaN(price) || price < 0) {
      errors.push('Le prix doit être un nombre positif');
    }
  }
  return errors.length > 0 ? errors.join('. ') : null;
}

function validateCategoryInput(data) {
  if (!data.name || String(data.name).trim().length < 1) {
    return 'Le nom de la catégorie est requis';
  }
  if (String(data.name).length > 100) {
    return 'Le nom de la catégorie ne doit pas dépasser 100 caractères';
  }
  return null;
}

// ─── Mask sensitive data ─────────────────────────────────────────────────────

function maskSecret(value) {
  if (!value || typeof value !== 'string') return '';
  if (value.length <= 8) return '••••••••';
  return '••••' + value.slice(-4);
}

function sanitizeMerchant(merchant) {
  return {
    ...merchant,
    payment: {
      ...merchant.payment,
      secretKey: maskSecret(merchant.payment?.secretKey),
      webhookHash: maskSecret(merchant.payment?.webhookHash),
    }
  };
}

// ─── Register routes ─────────────────────────────────────────────────────────

function registerAdminApiRoutes(app) {
  const publicRouter = express.Router();
  publicRouter.use(express.json());
  
  publicRouter.post('/setup/:slug/notchpay', async (req, res) => {
    try {
      const { publicKey, secretKey, webhookHash } = req.body;
      const slug = req.params.slug;
      
      if (!publicKey || !secretKey) {
        return res.status(400).json({ error: 'Public Key et Secret Key sont requis.' });
      }

      const { query, isDbEnabled } = require('./db');
      if (!isDbEnabled()) return res.status(503).json({ error: 'Base de données requise.' });
      
      const mRes = await query('SELECT id FROM merchants WHERE slug = $1', [slug]);
      if (mRes.rowCount === 0) return res.status(404).json({ error: 'Commerçant non trouvé.' });
      const merchantId = mRes.rows[0].id;
      
      const pRes = await query('SELECT public_key FROM merchant_payment_accounts WHERE merchant_id = $1 AND provider = $2', [merchantId, 'notchpay']);
      if (pRes.rowCount > 0 && pRes.rows[0].public_key) {
        return res.status(403).json({ error: 'Les paiements sont déjà configurés pour ce commerce. Contactez l\'administrateur.' });
      }
      
      await query(
        `INSERT INTO merchant_payment_accounts (merchant_id, provider, public_key, secret_key, webhook_hash, sandbox)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (merchant_id, provider)
         DO UPDATE SET public_key = EXCLUDED.public_key, secret_key = EXCLUDED.secret_key, webhook_hash = EXCLUDED.webhook_hash, updated_at = NOW()`,
        [merchantId, 'notchpay', publicKey, secretKey, webhookHash || '', true]
      );
      
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.use('/api/public', publicRouter);

  const router = express.Router();
  router.use(express.json());
  router.use(apiAuth);

  // Get all merchants and statuses
  router.get('/merchants', async (req, res) => {
    try {
      const merchants = await listMerchants();
      
      const data = merchants.map(m => {
        const hasCredentials = !!(m.whatsapp?.phoneNumberId && m.whatsapp?.accessToken);
        return {
          ...sanitizeMerchant(m),
          status: hasCredentials ? 'active' : 'not_configured',
          whatsapp: {
            ...m.whatsapp,
            accessToken: maskSecret(m.whatsapp?.accessToken),
          },
        };
      });
      
      res.json(data);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Create a merchant
  router.post('/merchants', async (req, res) => {
    try {
      const validationError = validateMerchantInput(req.body);
      if (validationError) return res.status(400).json({ error: validationError });
      
      const merchant = await createMerchant(req.body);
      res.status(201).json(sanitizeMerchant(merchant));
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  // Update a merchant
  router.put('/merchants/:slug', async (req, res) => {
    try {
      const validationError = validateMerchantInput(req.body);
      if (validationError) return res.status(400).json({ error: validationError });
      
      const merchant = await updateMerchant(req.params.slug, req.body);
      if (!merchant) return res.status(404).json({ error: 'Commerçant non trouvé' });
      
      res.json(sanitizeMerchant(merchant));
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  // Start a merchant (verify credentials)
  router.post('/merchants/:slug/start', async (req, res) => {
    try {
      const merchant = await loadMerchantBySlug(req.params.slug);
      if (!merchant) return res.status(404).json({ error: 'Commerçant non trouvé' });
      
      const hasCredentials = !!(merchant.whatsapp?.phoneNumberId && merchant.whatsapp?.accessToken);
      res.json({ status: hasCredentials ? 'active' : 'not_configured' });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get merchant status
  router.get('/merchants/:slug/status', async (req, res) => {
    try {
      const merchant = await loadMerchantBySlug(req.params.slug);
      if (!merchant) return res.status(404).json({ error: 'Commerçant non trouvé' });
      
      const hasCredentials = !!(merchant.whatsapp?.phoneNumberId && merchant.whatsapp?.accessToken);
      res.json({
        status: hasCredentials ? 'active' : 'not_configured',
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });
  
  // Delete a merchant
  router.delete('/merchants/:slug', async (req, res) => {
    try {
      const success = await deleteMerchantBySlug(req.params.slug);
      if (!success) return res.status(404).json({ error: 'Commerçant non trouvé' });
      
      res.json({ success: true });
    } catch (error) {
      console.error(`Erreur suppression commerçant: ${error.message}`);
      res.status(500).json({ error: error.message });
    }
  });

  // --- Catalog Management ---

  router.get('/merchants/:slug/catalog', async (req, res) => {
    try {
      const merchant = await loadMerchantBySlug(req.params.slug);
      if (!merchant) return res.status(404).json({ error: 'Commerçant non trouvé' });
      const catalog = await getMerchantCatalog(merchant);
      res.json(catalog);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/merchants/:slug/catalog/categories', async (req, res) => {
    try {
      const validationError = validateCategoryInput(req.body);
      if (validationError) return res.status(400).json({ error: validationError });
      
      const merchant = await loadMerchantBySlug(req.params.slug);
      if (!merchant) return res.status(404).json({ error: 'Commerçant non trouvé' });
      const category = await saveCategory(merchant, req.body);
      res.json(category);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  router.delete('/merchants/:slug/catalog/categories/:id', async (req, res) => {
    try {
      const merchant = await loadMerchantBySlug(req.params.slug);
      if (!merchant) return res.status(404).json({ error: 'Commerçant non trouvé' });
      await deleteCategory(merchant, req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/merchants/:slug/catalog/products', async (req, res) => {
    try {
      const validationError = validateProductInput(req.body);
      if (validationError) return res.status(400).json({ error: validationError });
      
      const merchant = await loadMerchantBySlug(req.params.slug);
      if (!merchant) return res.status(404).json({ error: 'Commerçant non trouvé' });
      const product = await saveProduct(merchant, req.body);
      res.json(product);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  router.delete('/merchants/:slug/catalog/products/:id', async (req, res) => {
    try {
      const merchant = await loadMerchantBySlug(req.params.slug);
      if (!merchant) return res.status(404).json({ error: 'Commerçant non trouvé' });
      await deleteProduct(merchant, req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });
  // --- Delivery Zones Management ---

  router.get('/merchants/:slug/zones', async (req, res) => {
    try {
      const merchant = await loadMerchantBySlug(req.params.slug);
      if (!merchant) return res.status(404).json({ error: 'Commerçant non trouvé' });
      const zones = await getMerchantZones(merchant);
      res.json(zones);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/merchants/:slug/zones', async (req, res) => {
    try {
      const merchant = await loadMerchantBySlug(req.params.slug);
      if (!merchant) return res.status(404).json({ error: 'Commerçant non trouvé' });
      const zone = await saveZone(merchant, req.body);
      res.status(201).json(zone);
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  router.put('/merchants/:slug/zones/:id', async (req, res) => {
    try {
      const merchant = await loadMerchantBySlug(req.params.slug);
      if (!merchant) return res.status(404).json({ error: 'Commerçant non trouvé' });
      const zone = await saveZone(merchant, { ...req.body, id: req.params.id });
      res.json(zone);
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  router.delete('/merchants/:slug/zones/:id', async (req, res) => {
    try {
      const merchant = await loadMerchantBySlug(req.params.slug);
      if (!merchant) return res.status(404).json({ error: 'Commerçant non trouvé' });
      const success = await deleteZone(merchant, req.params.id);
      if (!success) return res.status(404).json({ error: 'Zone non trouvée' });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });


  // ─── Auth check endpoint (cookie-based) ──────────────────────────────────
  router.get('/me', (req, res) => {
    // If we reach here, apiAuth already validated the token
    res.json({ authenticated: true });
  });

  // ─── Public login route (with rate limiting) ─────────────────────────────
  let loginRateLimit;
  try {
    const rateLimit = require('express-rate-limit');
    loginRateLimit = rateLimit({
      windowMs: 15 * 60 * 1000, // 15 minutes
      max: 5,
      message: { error: 'Trop de tentatives. Réessayez dans 15 minutes.' },
      standardHeaders: true,
      legacyHeaders: false,
    });
  } catch {
    loginRateLimit = (req, res, next) => next();
  }

  app.post('/api/admin/login', loginRateLimit, express.json(), (req, res) => {
    if (!isAdminEnabled()) return res.status(503).json({ error: 'Désactivé' });
    if (timingSafeStringEqual(req.body?.token, ADMIN_TOKEN)) {
      res.cookie('admin_token', req.body.token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 12 * 60 * 60 * 1000,
      });
      // Don't return the token in JSON — cookie is enough
      return res.json({ success: true });
    }
    res.status(401).json({ error: 'Token invalide' });
  });

  // ─── Logout (clear cookie) ───────────────────────────────────────────────
  app.post('/api/admin/logout', (req, res) => {
    res.clearCookie('admin_token');
    res.json({ success: true });
  });

  app.use('/api/admin', router);
}

module.exports = { registerAdminApiRoutes };
