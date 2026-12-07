const mysql = require('mysql2/promise');
const { config } = require('./env');

let activePool = null;
let activeTarget = null;

function sanitizeDbTarget(dbCfg) {
  if (!dbCfg || !dbCfg.host) return '(not configured)';
  const port = dbCfg.port || 3306;
  const dbName = dbCfg.database || '(none)';
  return `mysql://${dbCfg.host}:${port}/${dbName}`;
}

function buildPoolOptions(overrides = {}) {
  const cfg = {
    ...config.db,
    ...overrides
  };

  if (!cfg.host || !cfg.user || !cfg.database) {
    throw new Error('MySQL host, user, and database name are required.');
  }

  return {
    host: cfg.host,
    port: cfg.port || 3306,
    user: cfg.user,
    password: cfg.password ?? '',
    database: cfg.database,
    waitForConnections: true,
    connectionLimit: cfg.connectionLimit || 10,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 0,
    dateStrings: ['DATE'],
    timezone: 'Z',
    ...(cfg.ssl ? { ssl: cfg.ssl } : { allowPublicKeyRetrieval: Boolean(cfg.allowPublicKeyRetrieval) })
  };
}

async function connectDB(overrides = {}) {
  if (activePool) {
    return activePool;
  }

  const options = buildPoolOptions(overrides);
  const pool = mysql.createPool(options);

  try {
    await pool.query('SELECT 1');
  } catch (err) {
    await pool.end().catch(() => {});
    throw err;
  }

  activePool = pool;
  activeTarget = {
    host: options.host,
    port: options.port,
    database: options.database
  };

  if (!config.isTest) {
    console.log(`[MySQL] Connected (${sanitizeDbTarget(activeTarget)})`);
  }

  return activePool;
}

function getPool() {
  if (!activePool) {
    throw new Error('MySQL connection pool is not initialized. Call connectDB() first.');
  }
  return activePool;
}

async function query(sql, params = []) {
  const pool = getPool();
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function withTransaction(work) {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (err) {
    await connection.rollback().catch(() => {});
    throw err;
  } finally {
    connection.release();
  }
}

async function disconnectDB() {
  if (activePool) {
    const closing = activePool;
    activePool = null;
    activeTarget = null;
    await closing.end();
  }
}

async function getDatabaseHealth() {
  if (!activePool) {
    return {
      connected: false,
      engine: 'mysql',
      state: 'disconnected'
    };
  }

  try {
    await activePool.query('SELECT 1');
    return {
      connected: true,
      engine: 'mysql',
      database: activeTarget ? activeTarget.database : config.db.database,
      state: 'connected'
    };
  } catch {
    return {
      connected: false,
      engine: 'mysql',
      state: 'error'
    };
  }
}

module.exports = {
  buildPoolOptions,
  connectDB,
  disconnectDB,
  getPool,
  query,
  withTransaction,
  getDatabaseHealth,
  sanitizeDbTarget
};
