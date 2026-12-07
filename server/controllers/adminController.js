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

const createUser = asyncHandler(async (req, res) => {
  const user = await adminService.createUser(req.validatedAdminUserCreate);

  res.status(201).json({
    success: true,
    data: { user }
  });
});

const updateUser = asyncHandler(async (req, res) => {
  const user = await adminService.updateUser(req.params.id, req.validatedAdminUserUpdate);

  res.status(200).json({
    success: true,
    data: { user }
  });
});

const updateUserRole = asyncHandler(async (req, res) => {
  const user = await adminService.updateUserRole(
    req.params.id,
    req.validatedRoleUpdate.role
  );

  res.status(200).json({
    success: true,
    data: { user }
  });
});

const updateUserStatus = asyncHandler(async (req, res) => {
  const user = await adminService.updateUserStatus(
    req.params.id,
    req.validatedStatusUpdate.isActive
  );

  res.status(200).json({
    success: true,
    data: { user }
  });
});

module.exports = {
  listUsers,
  createUser,
  updateUser,
  updateUserRole,
  updateUserStatus
};
