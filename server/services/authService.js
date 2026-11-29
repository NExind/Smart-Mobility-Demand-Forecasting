const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { config } = require('../config/env');
const { User, ROLES } = require('../models/User');
const {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError
} = require('../utils/errors');

function signAuthToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role
    },
    config.jwtSecret,
    {
      algorithm: 'HS256',
      expiresIn: config.jwtExpiresIn
    }
  );
}

function getAuthCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
    maxAge: config.cookieMaxAgeMs
  };
}

function getClearCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/'
  };
}

async function registerUser({ name, email, password }) {
  const existing = await User.findOne({ email });
  if (existing) {
    throw new ConflictError('An account with this email already exists');
  }

  const passwordHash = await bcrypt.hash(password, config.bcryptSaltRounds);
  const user = await User.create({
    name,
    email,
    passwordHash,
    role: ROLES.RIDER,
    isActive: true
  });

  const token = signAuthToken(user);
  return {
    user: user.toSafeObject(),
    token
  };
}

async function loginUser({ email, password }) {
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user) {
    throw new UnauthorizedError('Invalid email or password');
  }

  const passwordMatches = await bcrypt.compare(password, user.passwordHash);
  if (!passwordMatches) {
    throw new UnauthorizedError('Invalid email or password');
  }

  if (!user.isActive) {
    throw new ForbiddenError('Account is deactivated. Contact an administrator.');
  }

  const token = signAuthToken(user);
  return {
    user: user.toSafeObject(),
    token
  };
}

async function getCurrentUser(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw new NotFoundError('User account not found');
  }
  return user.toSafeObject();
}

async function updateOwnProfile(userId, updates) {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) {
    throw new NotFoundError('User account not found');
  }

  if (updates.name !== undefined) {
    user.name = updates.name;
  }

  if (updates.newPassword !== undefined) {
    const matches = await bcrypt.compare(updates.currentPassword, user.passwordHash);
    if (!matches) {
      throw new BadRequestError('Current password is incorrect');
    }
    user.passwordHash = await bcrypt.hash(updates.newPassword, config.bcryptSaltRounds);
  }

  await user.save();
  return user.toSafeObject();
}

module.exports = {
  signAuthToken,
  getAuthCookieOptions,
  getClearCookieOptions,
  registerUser,
  loginUser,
  getCurrentUser,
  updateOwnProfile
};
