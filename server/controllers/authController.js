const { config } = require('../config/env');
const authService = require('../services/authService');
const { asyncHandler } = require('../utils/errors');

const register = asyncHandler(async (req, res) => {
  const { user, token } = await authService.registerUser(req.validatedRegister);
  res.cookie(config.cookieName, token, authService.getAuthCookieOptions());

  res.status(201).json({
    success: true,
    data: { user }
  });
});

const login = asyncHandler(async (req, res) => {
  const { user, token } = await authService.loginUser(req.validatedLogin);
  res.cookie(config.cookieName, token, authService.getAuthCookieOptions());

  res.status(200).json({
    success: true,
    data: { user }
  });
});

const logout = asyncHandler(async (_req, res) => {
  res.clearCookie(config.cookieName, authService.getClearCookieOptions());
  res.status(200).json({
    success: true,
    data: { message: 'Logged out successfully' }
  });
});

const me = asyncHandler(async (req, res) => {
  const user = await authService.getCurrentUser(req.userId);
  res.status(200).json({
    success: true,
    data: { user }
  });
});

const updateProfile = asyncHandler(async (req, res) => {
  const user = await authService.updateOwnProfile(req.userId, req.validatedProfileUpdate);
  res.status(200).json({
    success: true,
    data: { user }
  });
});

module.exports = {
  register,
  login,
  logout,
  me,
  updateProfile
};
