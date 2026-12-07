const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { config } = require('../config/env');

const MIGRATIONS_DIR = path.resolve(__dirname, 'migrations');

function buildAdminConnectionOptions(dbConfig, { includeDatabase = true } = {}) {
  const opts = {
    host: dbConfig.host,
    port: dbConfig.port || 3306,
    user: dbConfig.user,
    password: dbConfig.password ?? '',
    multipleStatements: true,
    timezone: 'Z',
    ...(dbConfig.ssl
      ? { ssl: dbConfig.ssl }
      : { allowPublicKeyRetrieval: Boolean(dbConfig.allowPublicKeyRetrieval) })
  };
  if (includeDatabase && dbConfig.database) {
    opts.database = dbConfig.database;
  }
  return opts;
}

async function ensureDatabaseExists(dbConfig) {
  try {
    const directConn = await mysql.createConnection(buildAdminConnectionOptions(dbConfig, { includeDatabase: true }));
    await directConn.end();
    return;
  } catch (err) {
    if (err && err.code !== 'ER_BAD_DB_ERROR') {
      throw err;
    }
  }

  const serverConn = await mysql.createConnection(buildAdminConnectionOptions(dbConfig, { includeDatabase: false }));
  try {
    const safeDbName = String(dbConfig.database).replace(/`/g, '``');
    await serverConn.query(
      `CREATE DATABASE IF NOT EXISTS \`${safeDbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await serverConn.end();
  }
}

function listMigrationFiles() {
  if (!fs.existsSync(MIGRATIONS_DIR)) {
    return [];
  }

  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => /^\d+_[a-z0-9_]+\.sql$/i.test(file))
    .sort()
    .map((file) => {
      const version = file.split('_', 1)[0];
      return {
        version,
        name: file,
        fullPath: path.join(MIGRATIONS_DIR, file)
      };
    });
}

async function runMigrations({ dbConfig = config.db, createDatabaseIfMissing = true, silent = false } = {}) {
  if (!dbConfig.host || !dbConfig.user || !dbConfig.database) {
    throw new Error('MySQL configuration (host, user, database) is required to run migrations.');
  }

  if (createDatabaseIfMissing) {
    await ensureDatabaseExists(dbConfig);
  }

  const connection = await mysql.createConnection(buildAdminConnectionOptions(dbConfig, { includeDatabase: true }));
  const appliedNow = [];

  try {
    await connection.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(32) NOT NULL,
        name VARCHAR(200) NOT NULL,
        applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (version)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    const [existingRows] = await connection.query('SELECT version FROM schema_migrations');
    const appliedVersions = new Set(existingRows.map((row) => String(row.version)));

    const migrations = listMigrationFiles();
    for (const migration of migrations) {
      if (appliedVersions.has(migration.version)) {
        continue;
      }

      const sql = fs.readFileSync(migration.fullPath, 'utf8');
      await connection.query(sql);
      await connection.query(
        'INSERT INTO schema_migrations (version, name) VALUES (?, ?)',
        [migration.version, migration.name]
      );
      appliedNow.push(migration.name);
      if (!silent) {
        console.log(`[Migrate] Applied ${migration.name}`);
      }
    }

    if (!silent && appliedNow.length === 0) {
      console.log('[Migrate] Schema is already up to date.');
    }

    return { applied: appliedNow, totalAvailable: migrations.length };
  } finally {
    await connection.end();
  }
}

module.exports = {
  MIGRATIONS_DIR,
  ensureDatabaseExists,
  listMigrationFiles,
  runMigrations
};
