const express = require('express');
const authController = require('../controllers/authController');
const { authenticate } = require('../middleware/auth');
const { createLoginRateLimiter } = require('../middleware/rateLimiter');
const {
  validateRegisterInput,
  validateLoginInput,
  validateUpdateProfileInput
} = require('../middleware/validate');

function createAuthRouter() {
  const router = express.Router();
  const loginRateLimiter = createLoginRateLimiter();

  router.post('/register', validateRegisterInput, authController.register);
  router.post('/login', loginRateLimiter, validateLoginInput, authController.login);
  router.post('/logout', authController.logout);
  router.get('/me', authenticate, authController.me);
  router.patch('/me', authenticate, validateUpdateProfileInput, authController.updateProfile);

  return router;
}

module.exports = createAuthRouter;
