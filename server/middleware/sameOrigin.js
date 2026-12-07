const { config } = require('../config/env');
const { ForbiddenError } = require('../utils/errors');

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function normalizeOrigin(value) {
  if (!value || typeof value !== 'string') return null;
  try {
    const parsed = new URL(value);
    return `${parsed.protocol}//${parsed.host}`.toLowerCase();
  } catch {
    return null;
  }
}

function getAllowedOrigins(req) {
  const allowed = new Set(config.corsOrigins.map((origin) => origin.toLowerCase()));
  const host = req.get('host');
  if (host) {
    allowed.add(`${req.protocol}://${host}`.toLowerCase());
  }
  return allowed;
}

/**
 * Enforces same-origin validation for browser state-changing requests
 * when Origin or Referer headers are present.
 */
function sameOriginProtection(req, _res, next) {
  if (!STATE_CHANGING_METHODS.has(req.method)) {
    return next();
  }

  const originHeader = req.get('origin');
  const refererHeader = req.get('referer');

  if (!originHeader && !refererHeader) {
    return next();
  }

  const allowedOrigins = getAllowedOrigins(req);

  if (originHeader) {
    const normalizedOrigin = normalizeOrigin(originHeader);
    if (!normalizedOrigin || !allowedOrigins.has(normalizedOrigin)) {
      return next(new ForbiddenError('Cross-origin request rejected'));
    }
  } else if (refererHeader) {
    const normalizedReferer = normalizeOrigin(refererHeader);
    if (!normalizedReferer || !allowedOrigins.has(normalizedReferer)) {
      return next(new ForbiddenError('Cross-origin referer rejected'));
    }
  }

  return next();
}

module.exports = {
  sameOriginProtection
};
