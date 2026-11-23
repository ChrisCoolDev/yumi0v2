const fs = require('fs');
const path = require('path');
const { isDbEnabled, query } = require('./db');
const { getCachedDefaultMerchant, getMerchantKey } = require('./merchant');

const PRODUCTS_PATH = path.join(__dirname, '..', 'data', 'products.json');
const CURRENCY = process.env.CURRENCY || 'FCFA';

let fileCatalog = null;

/**
 * Load catalog from JSON file (fallback / seed source)
 */
function loadCatalog() {
  try {
    const raw = fs.readFileSync(PRODUCTS_PATH, 'utf-8');
    fileCatalog = JSON.parse(raw);
    const count = getAllFileProducts().length;
    console.log(`📦 Catalogue fichier chargé: ${count} produits.`);
    return fileCatalog;
  } catch (error) {
    console.error('⚠️ Erreur chargement catalogue:', error.message);
    fileCatalog = { categories: [] };
    return fileCatalog;
  }
}

/**
 * Resolve merchant scope while keeping backward compatibility.
 */
function resolveMerchant(scope) {
  if (scope?.merchant) return scope.merchant;
  if (scope?.id || scope?.slug) return scope;
  return getCachedDefaultMerchant();
}

/**
 * Get all products from JSON as a flat array
 */
function getAllFileProducts() {
  if (!fileCatalog) loadCatalog();
  const products = [];
  for (const category of fileCatalog.categories) {
    for (const product of category.products) {
      products.push({ ...product, category: category.name });
    }
  }
  return products;
}

/**
 * Get all products as a flat array for a merchant.
 */
async function getAllProducts(scope) {
  const merchant = resolveMerchant(scope);

  if (isDbEnabled() && getMerchantKey(merchant) !== 'default') {
    const result = await query(
      `SELECT
        p.product_number AS id,
        p.name,
        p.name_en,
        p.description,
        p.price,
        c.name AS category,
        c.name_en AS category_en,
        c.sort_order AS category_sort_order,
        p.sort_order AS product_sort_order
      FROM products p
      LEFT JOIN product_categories c ON c.id = p.category_id
      WHERE p.merchant_id = $1 AND p.is_active = TRUE
      ORDER BY c.sort_order ASC, p.sort_order ASC, p.product_number ASC`,
      [getMerchantKey(merchant)],
    );

    if (result.rows.length > 0) return result.rows;
  }

  return getAllFileProducts();
}

/**
 * Find a product by ID
 */
async function findProductById(scopeOrId, maybeId) {
  const hasScope = maybeId !== undefined;
  const scope = hasScope ? scopeOrId : undefined;
  const id = hasScope ? maybeId : scopeOrId;
  const merchant = resolveMerchant(scope);

  if (isDbEnabled() && getMerchantKey(merchant) !== 'default') {
    const result = await query(
      `SELECT
        p.product_number AS id,
        p.name,
        p.name_en,
        p.description,
        p.price,
        c.name AS category
      FROM products p
      LEFT JOIN product_categories c ON c.id = p.category_id
      WHERE p.merchant_id = $1 AND p.product_number = $2 AND p.is_active = TRUE
      LIMIT 1`,
      [getMerchantKey(merchant), id],
    );
    if (result.rows[0]) return result.rows[0];
  }

  return getAllFileProducts().find((p) => p.id === id) || null;
}

/**
 * Search products by name (fuzzy)
 */
async function searchProducts(scope, searchQuery) {
  const q = String(searchQuery || '').toLowerCase().trim();
  const products = await getAllProducts(scope);
  return products.filter(
    (p) =>
      p.name.toLowerCase().includes(q) ||
      (p.description && p.description.toLowerCase().includes(q))
  );
}

/**
 * Format price with currency
 */
function formatPrice(price) {
  return `${price.toLocaleString('fr-FR')} ${CURRENCY}`;
}

/**
 * Get full catalog as formatted text for WhatsApp
 */
async function getCatalogText(scopeOrLang = 'fr', maybeLang) {
  const lang = maybeLang || (typeof scopeOrLang === 'string' ? scopeOrLang : 'fr');
  const scope = typeof scopeOrLang === 'string' ? undefined : scopeOrLang;
  const merchant = resolveMerchant(scope);

  let text = `*Notre carte*\n\n`;

  if (isDbEnabled() && getMerchantKey(merchant) !== 'default') {
    const result = await query(
      `SELECT
        c.name,
        c.name_en,
        c.sort_order,
        COALESCE(
          json_agg(
            json_build_object(
              'id', p.product_number,
              'name', p.name,
              'name_en', p.name_en,
              'price', p.price
            )
            ORDER BY p.sort_order ASC, p.product_number ASC
          ) FILTER (WHERE p.id IS NOT NULL),
          '[]'::json
        ) AS products
      FROM product_categories c
      LEFT JOIN products p ON p.category_id = c.id AND p.is_active = TRUE
      WHERE c.merchant_id = $1
      GROUP BY c.id
      ORDER BY c.sort_order ASC`,
      [getMerchantKey(merchant)],
    );

    if (result.rows.length > 0) {
      for (const category of result.rows) {
        const catName = lang === 'en' && category.name_en ? category.name_en : category.name;
        text += `*${catName}*\n`;

        for (const product of category.products || []) {
          const prodName = lang === 'en' && product.name_en ? product.name_en : product.name;
          text += `${prodName} — ${formatPrice(product.price)}\n`;
        }
        text += '\n';
      }

      text += `Dis-moi ce qui te fait envie :)`;
      return text;
    }
  }

  if (!fileCatalog) loadCatalog();

  for (const category of fileCatalog.categories) {
    const catName = lang === 'en' && category.name_en ? category.name_en : category.name;
    text += `*${catName}*\n`;

    for (const product of category.products) {
      const prodName = lang === 'en' && product.name_en ? product.name_en : product.name;
      text += `${prodName} — ${formatPrice(product.price)}\n`;
    }
    text += '\n';
  }

  text += `Dis-moi ce qui te fait envie :)`;

  return text;
}

// Pre-load catalog on module import
loadCatalog();

/**
 * Get compact catalog for LLM context
 */
async function getCompactCatalog(scope) {
  const products = await getAllProducts(scope);
  if (products.length === 0) return 'Le menu est vide.';
  
  return products.map(p => `- ID:${p.id} | ${p.name} | ${formatPrice(p.price)}`).join('\n');
}

module.exports = {
  loadCatalog,
  getAllProducts,
  findProductById,
  searchProducts,
  formatPrice,
  getCatalogText,
  getCompactCatalog,
};
