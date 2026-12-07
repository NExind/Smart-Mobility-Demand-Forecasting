const { User, ROLES } = require('../models/User');
const { BadRequestError, NotFoundError } = require('../utils/errors');

async function listUsers({ page = 1, limit = 20, role, isActive, search } = {}) {
  return User.list({ page, limit, role, isActive, search });
}

async function createUser({ name, email, role = ROLES.RIDER, isActive = true }) {
  return User.create({ name, email, role, isActive });
}

async function updateUser(targetUserId, updates) {
  const user = await User.findById(targetUserId);
  if (!user) {
    throw new NotFoundError('User not found');
  }

  if (
    user.role === ROLES.ADMIN &&
    user.isActive &&
    ((updates.role !== undefined && updates.role !== ROLES.ADMIN) || updates.isActive === false)
  ) {
    const activeAdmins = await User.countActiveAdmins();
    if (activeAdmins <= 1) {
      throw new BadRequestError('Cannot demote or deactivate the last active Administrator');
    }
  }

  return User.updateById(targetUserId, updates);
}

async function updateUserRole(targetUserId, nextRole) {
  return updateUser(targetUserId, { role: nextRole });
}

async function updateUserStatus(targetUserId, isActive) {
  return updateUser(targetUserId, { isActive });
}

module.exports = {
  listUsers,
  createUser,
  updateUser,
  updateUserRole,
  updateUserStatus
};
