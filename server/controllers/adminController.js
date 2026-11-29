const adminService = require('../services/adminService');
const { asyncHandler } = require('../utils/errors');

const listUsers = asyncHandler(async (req, res) => {
  const { page, limit, role, isActive, search } = req.query || {};
  const result = await adminService.listUsers({
    page,
    limit,
    role,
    isActive,
    search
  });

  res.status(200).json({
    success: true,
    data: result.users,
    pagination: result.pagination
  });
});

const updateUserRole = asyncHandler(async (req, res) => {
  const user = await adminService.updateUserRole(
    req.params.id,
    req.validatedRoleUpdate.role,
    req.userId
  );

  res.status(200).json({
    success: true,
    data: { user }
  });
});

const updateUserStatus = asyncHandler(async (req, res) => {
  const user = await adminService.updateUserStatus(
    req.params.id,
    req.validatedStatusUpdate.isActive,
    req.userId
  );

  res.status(200).json({
    success: true,
    data: { user }
  });
});

module.exports = {
  listUsers,
  updateUserRole,
  updateUserStatus
};
