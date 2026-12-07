const path = require('path');
const dotenv = require('dotenv');

if (process.env.NODE_ENV !== 'test') {
  dotenv.config({ path: path.resolve(process.cwd(), '.env') });
}

function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseBool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return ['true', '1', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

function parseOriginList(rawValue) {
  if (!rawValue) return [];
  return String(rawValue)
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, '').toLowerCase())
    .filter(Boolean);
}

function getDatabaseUrl() {
  return String(process.env.DATABASE_URL || process.env.MYSQL_URL || '').trim();
}

function parseMysqlUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('DATABASE_URL must be a valid mysql:// connection URL.');
  }

  if (parsed.protocol !== 'mysql:' && parsed.protocol !== 'mysql2:') {
    throw new Error('DATABASE_URL must use the mysql:// protocol.');
  }

  const database = parsed.pathname.replace(/^\/+/, '');
  const sslMode = String(parsed.searchParams.get('ssl-mode') || parsed.searchParams.get('ssl') || '')
    .trim()
    .toLowerCase();

  return {
    host: parsed.hostname || '',
    port: parsed.port ? parsePositiveInt(parsed.port, 3306) : 3306,
    user: decodeURIComponent(parsed.username || ''),
    password: decodeURIComponent(parsed.password || ''),
    database: decodeURIComponent(database || ''),
    sslFromUrl: ['required', 'verify_ca', 'verify_identity', 'true', '1'].includes(sslMode)
  };
}

function isLoopbackHost(host) {
  return ['127.0.0.1', 'localhost', '::1'].includes(String(host || '').trim().toLowerCase());
}

function resolveDbConfig() {
  const rawUrl = getDatabaseUrl();
  if (rawUrl) {
    const parsed = parseMysqlUrl(rawUrl);
    const host = parsed.host || String(process.env.DB_HOST || '').trim();
    const sslEnabled = parseBool(process.env.DB_SSL, parsed.sslFromUrl);
    return {
      host,
      port: parsed.port || parsePositiveInt(process.env.DB_PORT, 3306),
      user: parsed.user || String(process.env.DB_USER || '').trim(),
      password:
        parsed.password !== ''
          ? parsed.password
          : process.env.DB_PASSWORD !== undefined
            ? String(process.env.DB_PASSWORD)
            : '',
      database: parsed.database || String(process.env.DB_NAME || '').trim(),
      connectionLimit: parsePositiveInt(process.env.DB_POOL_LIMIT, 10),
      allowPublicKeyRetrieval: parseBool(
        process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL,
        !sslEnabled && isLoopbackHost(host)
      ),
      ssl: sslEnabled
        ? {
            rejectUnauthorized: parseBool(process.env.DB_SSL_REJECT_UNAUTHORIZED, true)
          }
        : undefined
    };
  }

  const host = String(process.env.DB_HOST || '').trim();
  const sslEnabled = parseBool(process.env.DB_SSL, false);
  return {
    host,
    port: parsePositiveInt(process.env.DB_PORT, 3306),
    user: String(process.env.DB_USER || '').trim(),
    password: process.env.DB_PASSWORD !== undefined ? String(process.env.DB_PASSWORD) : '',
    database: String(process.env.DB_NAME || '').trim(),
    connectionLimit: parsePositiveInt(process.env.DB_POOL_LIMIT, 10),
    allowPublicKeyRetrieval: parseBool(
      process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL,
      !sslEnabled && isLoopbackHost(host)
    ),
    ssl: sslEnabled
      ? {
          rejectUnauthorized: parseBool(process.env.DB_SSL_REJECT_UNAUTHORIZED, true)
        }
      : undefined
  };
}

/**
 * Validates required runtime configuration without printing sensitive secret values.
 */
function validateEnv() {
  const db = resolveDbConfig();
  const missing = [];

  if (!db.host) missing.push('DB_HOST (or DATABASE_URL)');
  if (!db.user) missing.push('DB_USER (or DATABASE_URL)');
  if (!db.database) missing.push('DB_NAME (or DATABASE_URL)');
  if (!String(process.env.ML_SERVICE_URL || '').trim()) missing.push('ML_SERVICE_URL');

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variable(s): ${missing.join(', ')}. ` +
      'Copy .env.example to .env and configure them before starting the server.'
    );
  }

  if (process.env.NODE_ENV === 'production') {
    if (!db.password) {
      throw new Error('DB_PASSWORD (or password in DATABASE_URL) is required in production.');
    }

    const mlToken = String(process.env.ML_SERVICE_TOKEN || '').trim();
    if (!mlToken || mlToken.length < 32 || mlToken.startsWith('change-me')) {
      throw new Error(
        'ML_SERVICE_TOKEN must be at least 32 characters and changed from the example value in production.'
      );
    }

    const origins = parseOriginList(process.env.CORS_ORIGIN);
    if (origins.length === 0) {
      throw new Error(
        'CORS_ORIGIN must be explicitly configured with your production frontend origin(s).'
      );
    }

    // Fail closed if someone deploys this unauthenticated Admin app publicly without acknowledging perimeter protection.
    if (!parseBool(process.env.ALLOW_UNAUTHENTICATED_ADMIN, false)) {
      throw new Error(
        'Refusing to start unauthenticated Admin backend in production without perimeter access control. ' +
        'Place the service behind VPN/Zero-Trust/IP allowlist and set ALLOW_UNAUTHENTICATED_ADMIN=true.'
      );
    }
  }
}

const config = {
  get nodeEnv() {
    return process.env.NODE_ENV || 'development';
  },
  get isProduction() {
    return this.nodeEnv === 'production';
  },
  get isTest() {
    return this.nodeEnv === 'test';
  },
  get port() {
    return parsePositiveInt(process.env.PORT, 3000);
  },
  get host() {
    if (process.env.HOST && String(process.env.HOST).trim()) {
      return String(process.env.HOST).trim();
    }
    return this.isProduction ? '0.0.0.0' : '127.0.0.1';
  },
  get db() {
    return resolveDbConfig();
  },
  get corsOrigins() {
    return parseOriginList(process.env.CORS_ORIGIN);
  },
  get mlServiceUrl() {
    return String(process.env.ML_SERVICE_URL || '').replace(/\/+$/, '');
  },
  get mlServiceToken() {
    return String(process.env.ML_SERVICE_TOKEN || '').trim();
  },
  get mlRequestTimeoutMs() {
    return parsePositiveInt(process.env.ML_REQUEST_TIMEOUT_MS, 10000);
  },
  get allowUnauthenticatedAdmin() {
    return parseBool(process.env.ALLOW_UNAUTHENTICATED_ADMIN, !this.isProduction);
  }
};

module.exports = {
  config,
  validateEnv,
  resolveDbConfig
};
