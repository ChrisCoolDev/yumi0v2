const { isDbEnabled, query } = require('./db');

async function getMerchantZones(merchant) {
  if (!isDbEnabled() || merchant.id === 'default') {
    return require('../data/zones.json') || [];
  }

  const res = await query(
    `SELECT * FROM delivery_zones
     WHERE merchant_id = $1
     ORDER BY quarter ASC, sort_order ASC, name ASC`,
    [merchant.id]
  );
  
  return res.rows.map(r => ({
    id: r.id,
    zone_number: r.zone_number,
    quarter: r.quarter,
    name: r.name,
    price: r.price,
    is_active: r.is_active,
    sort_order: r.sort_order
  }));
}

async function saveZone(merchant, zoneData) {
  if (!isDbEnabled() || merchant.id === 'default') {
    throw new Error('La base de données est requise pour modifier les zones.');
  }

  const { id, quarter, name, price, is_active, sort_order, zone_number } = zoneData;
  const pQuarter = (quarter || 'Général').trim();
  const pName = String(name).trim();
  const pPrice = parseInt(price) || 0;
  
  // Create or Update
  if (id) {
    const res = await query(
      `UPDATE delivery_zones
       SET quarter = $1, name = $2, price = $3, is_active = $4, sort_order = $5, updated_at = NOW()
       WHERE id = $6 AND merchant_id = $7
       RETURNING *`,
      [pQuarter, pName, pPrice, is_active !== false, sort_order || 0, id, merchant.id]
    );
    return res.rows[0];
  } else {
    // Need a new zone_number. Find max.
    const maxRes = await query('SELECT MAX(zone_number) as max_num FROM delivery_zones WHERE merchant_id = $1', [merchant.id]);
    const nextNum = (maxRes.rows[0]?.max_num || 0) + 1;
    
    const res = await query(
      `INSERT INTO delivery_zones (merchant_id, quarter, zone_number, name, price, is_active, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [merchant.id, pQuarter, zone_number || nextNum, pName, pPrice, is_active !== false, sort_order || 0]
    );
    return res.rows[0];
  }
}

async function deleteZone(merchant, id) {
  if (!isDbEnabled() || merchant.id === 'default') return false;
  const res = await query(
    'DELETE FROM delivery_zones WHERE id = $1 AND merchant_id = $2 RETURNING id',
    [id, merchant.id]
  );
  return res.rowCount > 0;
}

module.exports = {
  getMerchantZones,
  saveZone,
  deleteZone
};
