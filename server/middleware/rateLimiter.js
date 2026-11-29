const rateLimit = require('express-rate-limit');
const { config } = require('../config/env');

function createLoginRateLimiter() {
  return rateLimit({
    windowMs: config.loginRateLimitWindowMs,
    limit: () => config.loginRateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many login attempts. Please try again later.'
        }
      });
    }
  });
}

module.exports = {
  createLoginRateLimiter
};
