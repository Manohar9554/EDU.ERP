const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { AppError, asyncHandler } = require('./errorHandler');

/**
 * Verifies the Bearer JWT access token and resolves the active user's role + permissions from PostgreSQL.
 */
const authenticate = asyncHandler(async (req, _res, next) => {
  const authHeader = req.headers.authorization || '';
  const [scheme, token] = authHeader.split(' ');

  if (scheme !== 'Bearer' || !token) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required.');
  }

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new AppError(500, 'CONFIG_ERROR', 'JWT_SECRET is not configured.');
  }

  const decoded = jwt.verify(token, secret);
  const userId = Number(decoded.sub);
  if (!Number.isInteger(userId)) {
    throw new AppError(401, 'INVALID_TOKEN', 'Invalid token subject.');
  }

  const result = await db.query(
    `SELECT
       u.id,
       u.name,
       u.email,
       u.is_active,
       r.id AS role_id,
       r.code AS role,
       r.name AS role_name,
       COALESCE(
         ARRAY_AGG(p.code ORDER BY p.code) FILTER (WHERE p.code IS NOT NULL),
         ARRAY[]::VARCHAR[]
       ) AS permissions
     FROM users u
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN role_permissions rp ON rp.role_id = r.id
     LEFT JOIN permissions p ON p.id = rp.permission_id
     WHERE u.id = $1
     GROUP BY u.id, r.id`,
    [userId]
  );

  const row = result.rows[0];
  if (!row || !row.is_active) {
    throw new AppError(401, 'UNAUTHORIZED', 'User account is inactive or no longer exists.');
  }

  req.user = {
    id: row.id,
    name: row.name,
    email: row.email,
    roleId: row.role_id,
    role: row.role,
    roleName: row.role_name,
    permissions: row.permissions || [],
  };
  req.ipAddress = req.ip || req.socket?.remoteAddress || null;

  next();
});

module.exports = { authenticate };
