const { User, ROLES } = require('../models/User');
const { BadRequestError, NotFoundError } = require('../utils/errors');

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function listUsers({ page = 1, limit = 20, role, isActive, search } = {}) {
  const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
  const filter = {};

  if (role && Object.values(ROLES).includes(role)) {
    filter.role = role;
  }

  if (isActive === 'true' || isActive === true) {
    filter.isActive = true;
  } else if (isActive === 'false' || isActive === false) {
    filter.isActive = false;
  }

  if (search && typeof search === 'string' && search.trim()) {
    const pattern = new RegExp(escapeRegex(search.trim().slice(0, 100)), 'i');
    filter.$or = [{ name: pattern }, { email: pattern }];
  }

  const skip = (safePage - 1) * safeLimit;
  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(safeLimit),
    User.countDocuments(filter)
  ]);

  const totalPages = Math.max(1, Math.ceil(total / safeLimit));

  return {
    users: users.map((u) => u.toSafeObject()),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages,
      hasNextPage: safePage < totalPages,
      hasPrevPage: safePage > 1
    }
  };
}

async function updateUserRole(targetUserId, nextRole, actingAdminId) {
  const user = await User.findById(targetUserId);
  if (!user) {
    throw new NotFoundError('User not found');
  }

  if (String(user._id) === String(actingAdminId) && nextRole !== ROLES.ADMIN) {
    throw new BadRequestError('Administrators cannot demote their own role');
  }

  user.role = nextRole;
  await user.save();
  return user.toSafeObject();
}

async function updateUserStatus(targetUserId, isActive, actingAdminId) {
  const user = await User.findById(targetUserId);
  if (!user) {
    throw new NotFoundError('User not found');
  }

  if (String(user._id) === String(actingAdminId) && !isActive) {
    throw new BadRequestError('Administrators cannot deactivate their own account');
  }

  user.isActive = isActive;
  await user.save();
  return user.toSafeObject();
}

module.exports = {
  listUsers,
  updateUserRole,
  updateUserStatus
};
