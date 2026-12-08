const mysql = require('mysql2/promise');

let pool = null;
let activeDbName = null;

function parseBool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return ['true', '1', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

function getDbConfig() {
  const rawUrl = String(process.env.DATABASE_URL || process.env.MYSQL_URL || '').trim();
  const sslEnv = process.env.DB_SSL;

  if (rawUrl) {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'mysql:' && parsed.protocol !== 'mysql2:') {
      throw new Error('DATABASE_URL must use mysql:// or mysql2:// protocol');
    }
    const sslParam = String(parsed.searchParams.get('ssl-mode') || parsed.searchParams.get('ssl') || '').toLowerCase();
    const sslFromUrl = ['required', 'verify_ca', 'verify_identity', 'true', '1'].includes(sslParam);
    const useSsl = parseBool(sslEnv, sslFromUrl);

    return {
      usingUrl: true,
      host: parsed.hostname || process.env.DB_HOST || '127.0.0.1',
      port: parsed.port ? Number.parseInt(parsed.port, 10) : Number.parseInt(process.env.DB_PORT || '3306', 10),
      user: decodeURIComponent(parsed.username || process.env.DB_USER || 'root'),
      password: parsed.password !== '' ? decodeURIComponent(parsed.password) : (process.env.DB_PASSWORD ?? ''),
      database: decodeURIComponent(parsed.pathname.replace(/^\/+/, '')) || process.env.DB_NAME || 'smart_mobility',
      ssl: useSsl ? { rejectUnauthorized: parseBool(process.env.DB_SSL_REJECT_UNAUTHORIZED, true) } : undefined
    };
  }

  const useSsl = parseBool(sslEnv, false);
  return {
    usingUrl: false,
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number.parseInt(process.env.DB_PORT || '3306', 10),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME || 'smart_mobility',
    ssl: useSsl ? { rejectUnauthorized: parseBool(process.env.DB_SSL_REJECT_UNAUTHORIZED, true) } : undefined
  };
}

function buildConnOptions(cfg, includeDatabase) {
  return {
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    ...(includeDatabase ? { database: includeDatabase } : {}),
    timezone: 'Z',
    ...(cfg.ssl ? { ssl: cfg.ssl } : { allowPublicKeyRetrieval: true })
  };
}

async function initDB(dbNameOverride) {
  if (pool) return pool;

  const cfg = getDbConfig();
  const dbName = dbNameOverride || cfg.database;
  const safeName = dbName.replace(/`/g, '``');

  if (!cfg.usingUrl || dbNameOverride) {
    const conn = await mysql.createConnection(buildConnOptions(cfg, null));
    try {
      await conn.query(
        `CREATE DATABASE IF NOT EXISTS \`${safeName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
    } finally {
      await conn.end();
    }
  }

  pool = mysql.createPool({
    ...buildConnOptions(cfg, dbName),
    waitForConnections: true,
    connectionLimit: 10,
    dateStrings: ['DATE']
  });
  activeDbName = dbName;

  // Ensure only users and predictions tables remain active.
  await pool.query('DROP TABLE IF EXISTS prediction_station_allocations, prediction_history, schema_migrations');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      email VARCHAR(254) NOT NULL UNIQUE,
      role ENUM('Admin', 'Operator', 'Rider') NOT NULL DEFAULT 'Rider',
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS predictions (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id BIGINT UNSIGNED NOT NULL,
      title VARCHAR(150) NOT NULL DEFAULT '',
      notes TEXT NOT NULL,
      target_date DATE NOT NULL,
      target_hour TINYINT UNSIGNED NOT NULL,
      latitude DECIMAL(9,6) NULL,
      longitude DECIMAL(9,6) NULL,
      predicted_trips DECIMAL(10,2) NOT NULL,
      demand_profile VARCHAR(64) NOT NULL,
      recommendation VARCHAR(80) NOT NULL,
      input_json JSON NOT NULL,
      response_json JSON NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_predictions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await seedDefaultUsers();
  return pool;
}

async function seedDefaultUsers() {
  const defaults = [
    ['System Administrator', 'admin@local.test', 'Admin', 1],
    ['Fleet Operator', 'operator@local.test', 'Operator', 1],
    ['City Rider', 'rider@local.test', 'Rider', 1]
  ];
  await pool.query(
    'INSERT IGNORE INTO users (name, email, role, is_active) VALUES ?',
    [defaults]
  );
}

function getPool() {
  if (!pool) throw new Error('Database not initialized. Call initDB() first.');
  return pool;
}

async function query(sql, params = []) {
  const [rows] = await getPool().query(sql, params);
  return rows;
}

async function closeDB() {
  if (pool) {
    const closing = pool;
    pool = null;
    activeDbName = null;
    await closing.end();
  }
}

async function getDatabaseHealth() {
  if (!pool) return { connected: false, engine: 'mysql', state: 'disconnected' };
  try {
    await pool.query('SELECT 1');
    return { connected: true, engine: 'mysql', database: activeDbName, state: 'connected' };
  } catch {
    return { connected: false, engine: 'mysql', state: 'error' };
  }
}

module.exports = {
  getDbConfig,
  initDB,
  seedDefaultUsers,
  getPool,
  query,
  closeDB,
  getDatabaseHealth
};

if (require.main === module) {
  require('dotenv').config({ path: require('path').resolve(__dirname, '..', '.env') });
  initDB()
    .then(() => closeDB())
    .then(() => {
      console.log('[DB] Schema initialized.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('[DB] Initialization failed:', err.message);
      process.exit(1);
    });
}
