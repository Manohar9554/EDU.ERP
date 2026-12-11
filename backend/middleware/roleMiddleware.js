const { AppError } = require('./errorHandler');

/**
 * Checks whether the authenticated user holds one of the allowed role codes.
 */
function requireRole(...allowedRoles) {
  return function roleGuard(req, _res, next) {
    if (!req.user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required.'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(403, 'FORBIDDEN', `Role ${req.user.role} is not permitted for this resource.`)
      );
    }
    return next();
  };
}

/**
 * Enforces permission flags resolved from role_permissions (no hardcoded role checks).
 */
function requirePermission(...requiredPermissions) {
  return function permissionGuard(req, _res, next) {
    if (!req.user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required.'));
    }
    const granted = new Set(req.user.permissions || []);
    const missing = requiredPermissions.filter((perm) => !granted.has(perm));
    if (missing.length > 0) {
      return next(
        new AppError(
          403,
          'FORBIDDEN',
          `Missing required permission: ${missing.join(', ')}`,
          { missing }
        )
      );
    }
    return next();
  };
}

module.exports = {
  requireRole,
  requirePermission,
};
