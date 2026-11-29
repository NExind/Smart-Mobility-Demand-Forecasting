const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { config } = require('../config/env');
const { User } = require('../models/User');
const { UnauthorizedError, ForbiddenError, asyncHandler } = require('../utils/errors');

const OBJECT_ID_HEX_REGEX = /^[a-f\d]{24}$/i;

function extractToken(req) {
  const cookieToken = req.cookies && req.cookies[config.cookieName];
  if (cookieToken && typeof cookieToken === 'string') {
    return cookieToken;
  }

  const authHeader = req.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }

  return null;
}

const authenticate = asyncHandler(async (req, _res, next) => {
  const token = extractToken(req);
  if (!token) {
    throw new UnauthorizedError('Authentication required');
  }

  let decoded;
  try {
    decoded = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    throw new UnauthorizedError('Invalid or expired authentication token');
  }

  const userId = decoded && decoded.sub;
  if (!userId || !OBJECT_ID_HEX_REGEX.test(String(userId)) || !mongoose.isValidObjectId(userId)) {
    throw new UnauthorizedError('Invalid authentication token subject');
  }

  const user = await User.findById(userId);
  if (!user) {
    throw new UnauthorizedError('User account no longer exists');
  }

  if (!user.isActive) {
    throw new ForbiddenError('Account is deactivated. Contact an administrator.');
  }

  req.user = user;
  req.userId = String(user._id);
  next();
});

module.exports = {
  authenticate,
  extractToken
};
