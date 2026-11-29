const path = require('path');
const dotenv = require('dotenv');

if (process.env.NODE_ENV !== 'test') {
  dotenv.config({ path: path.resolve(process.cwd(), '.env') });
}

const REQUIRED_VARS = ['MONGODB_URI', 'JWT_SECRET', 'ML_SERVICE_URL'];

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

/**
 * Validates required configuration without printing sensitive secret values.
 */
function validateEnv() {
  const missing = REQUIRED_VARS.filter((name) => {
    const val = process.env[name];
    return !val || String(val).trim() === '';
  });

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variable(s): ${missing.join(', ')}. ` +
      'Copy .env.example to .env and configure them before starting the server.'
    );
  }

  if (process.env.NODE_ENV === 'production') {
    const jwtSecret = String(process.env.JWT_SECRET || '').trim();
    if (jwtSecret.length < 32 || jwtSecret.startsWith('change-me')) {
      throw new Error(
        'JWT_SECRET must be at least 32 characters and changed from the example value in production.'
      );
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
  get mongodbUri() {
    return process.env.MONGODB_URI || '';
  },
  get jwtSecret() {
    return process.env.JWT_SECRET || '';
  },
  get jwtExpiresIn() {
    return process.env.JWT_EXPIRES_IN || '7d';
  },
  get cookieName() {
    return process.env.COOKIE_NAME || 'sm_auth_token';
  },
  get cookieSecure() {
    return parseBool(process.env.COOKIE_SECURE, this.isProduction);
  },
  get cookieMaxAgeMs() {
    return parsePositiveInt(process.env.COOKIE_MAX_AGE_MS, 7 * 24 * 60 * 60 * 1000);
  },
  get bcryptSaltRounds() {
    const rounds = parsePositiveInt(process.env.BCRYPT_SALT_ROUNDS, 12);
    return Math.min(Math.max(rounds, 4), 14);
  },
  get corsOrigins() {
    return parseOriginList(process.env.CORS_ORIGIN);
  },
  get loginRateLimitWindowMs() {
    return parsePositiveInt(process.env.LOGIN_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000);
  },
  get loginRateLimitMax() {
    return parsePositiveInt(process.env.LOGIN_RATE_LIMIT_MAX, 10);
  },
  get mlServiceUrl() {
    return String(process.env.ML_SERVICE_URL || '').replace(/\/+$/, '');
  },
  get mlServiceToken() {
    return String(process.env.ML_SERVICE_TOKEN || '').trim();
  },
  get mlRequestTimeoutMs() {
    return parsePositiveInt(process.env.ML_REQUEST_TIMEOUT_MS, 10000);
  }
};

module.exports = {
  config,
  validateEnv
};
