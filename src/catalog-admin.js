/**
 * Catalog Administration Module
 * Handles CRUD operations for products and categories.
 */

const { query, transaction } = require('./db');
const { getMerchantKey } = require('./merchant');

/**
 * Get full catalog for a merchant
 */
async function getMerchantCatalog(merchant) {
  const merchantId = getMerchantKey(merchant);
  
  const categoriesResult = await query(
    `SELECT * FROM product_categories 
     WHERE merchant_id = $1 
     ORDER BY sort_order ASC, name ASC`,
    [merchantId]
  );

  const productsResult = await query(
    `SELECT * FROM products 
     WHERE merchant_id = $1 
     ORDER BY category_id, sort_order ASC, product_number ASC`,
    [merchantId]
  );

  const productsByCategory = new Map();
  for (const product of productsResult.rows) {
    if (!productsByCategory.has(product.category_id)) {
      productsByCategory.set(product.category_id, []);
    }
    productsByCategory.get(product.category_id).push(product);
  }

  return categoriesResult.rows.map(cat => ({
    ...cat,
    products: productsByCategory.get(cat.id) || []
  }));
}

/**
 * Save or update a category
 */
async function saveCategory(merchant, categoryData) {
  const merchantId = getMerchantKey(merchant);
  const { id, name, name_en, sort_order } = categoryData;

  console.log(`[CatalogAdmin] saveCategory for merchant ${merchantId}, ID: ${id}`);

  if (id && id !== 'undefined' && id !== 'null') {
    const result = await query(
      `UPDATE product_categories 
       SET name = $1, name_en = $2, sort_order = $3, updated_at = NOW()
       WHERE id = $4 AND merchant_id = $5
       RETURNING *`,
      [name, name_en || null, sort_order || 0, id, merchantId]
    );
    if (result.rows.length === 0) {
      console.warn(`[CatalogAdmin] Category update failed: ID ${id} not found for merchant ${merchantId}`);
      // Fallback to insert if update failed (or handle as error)
    } else {
      return result.rows[0];
    }
  }
  
  // Insert new category
  const result = await query(
    `INSERT INTO product_categories (merchant_id, name, name_en, sort_order)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [merchantId, name, name_en || null, sort_order || 0]
  );
  return result.rows[0];
}

/**
 * Delete a category and its products
 */
async function deleteCategory(merchant, categoryId) {
  const merchantId = getMerchantKey(merchant);
  await query(
    'DELETE FROM product_categories WHERE id = $1 AND merchant_id = $2',
    [categoryId, merchantId]
  );
  return true;
}

/**
 * Save or update a product
 */
async function saveProduct(merchant, productData) {
  const merchantId = getMerchantKey(merchant);
  const { id, category_id, product_number, name, name_en, description, price, sort_order, is_active } = productData;

  console.log(`[CatalogAdmin] saveProduct for merchant ${merchantId}, ID: ${id}`);

  if (id && id !== 'undefined' && id !== 'null') {
    const result = await query(
      `UPDATE products 
       SET category_id = $1, product_number = $2, name = $3, name_en = $4, 
           description = $5, price = $6, sort_order = $7, is_active = $8, updated_at = NOW()
       WHERE id = $9 AND merchant_id = $10
       RETURNING *`,
      [category_id, product_number, name, name_en || null, description || null, price, sort_order || 0, is_active !== false, id, merchantId]
    );
    if (result.rows.length > 0) return result.rows[0];
  }
    // Auto-assign product number if not provided
    let finalProductNumber = product_number;
    if (!finalProductNumber) {
      const maxResult = await query(
        'SELECT MAX(product_number) as max_num FROM products WHERE merchant_id = $1',
        [merchantId]
      );
      finalProductNumber = (maxResult.rows[0].max_num || 0) + 1;
    }

    const result = await query(
      `INSERT INTO products (
        merchant_id, category_id, product_number, name, name_en, description, price, sort_order, is_active
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *`,
      [merchantId, category_id, finalProductNumber, name, name_en || null, description || null, price, sort_order || 0, is_active !== false]
    );
    return result.rows[0];
}

/**
 * Delete a product
 */
async function deleteProduct(merchant, productId) {
  const merchantId = getMerchantKey(merchant);
  await query(
    'DELETE FROM products WHERE id = $1 AND merchant_id = $2',
    [productId, merchantId]
  );
  return true;
}

module.exports = {
  getMerchantCatalog,
  saveCategory,
  deleteCategory,
  saveProduct,
  deleteProduct
};
