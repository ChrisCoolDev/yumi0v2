const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const DATABASE_URL = process.env.DATABASE_URL || '';
const SCHEMA_PATH = path.join(__dirname, 'db', 'schema.sql');

let pool = null;

function isDbEnabled() {
  return Boolean(DATABASE_URL);
}

function getPool() {
  if (!isDbEnabled()) return null;
  if (!pool) {
    pool = new Pool({
      connectionString: DATABASE_URL,
      ssl: (process.env.DATABASE_SSL || 'false') === 'true'
        ? { rejectUnauthorized: false }
        : false,
    });
  }
  return pool;
}

async function query(text, params = []) {
  const db = getPool();
  if (!db) return null;
  return db.query(text, params);
}

async function transaction(callback) {
  const db = getPool();
  if (!db) return callback(null);

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function initDatabase() {
  if (!isDbEnabled()) {
    console.log('🗄️  PostgreSQL désactivé (DATABASE_URL absent). Mode mémoire/fichiers.');
    return false;
  }

  const schema = fs.readFileSync(SCHEMA_PATH, 'utf-8');
  await query(schema);
  console.log('🗄️  PostgreSQL prêt.');
  return true;
}

async function closeDatabase() {
  if (pool) await pool.end();
  pool = null;
}

module.exports = {
  closeDatabase,
  getPool,
  initDatabase,
  isDbEnabled,
  query,
  transaction,
};
