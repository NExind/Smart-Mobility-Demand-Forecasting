const { UnauthorizedError, ForbiddenError } = require('../utils/errors');

function authorize(...allowedRoles) {
  return function roleGuard(req, _res, next) {
    if (!req.user) {
      return next(new UnauthorizedError('Authentication required'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new ForbiddenError('You do not have permission to access this resource')
      );
    }

    return next();
  };
}

module.exports = {
  authorize
};
