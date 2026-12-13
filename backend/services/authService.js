const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { recordAudit } = require('../utils/audit');

const REFRESH_COOKIE_NAME = 'mpics_refresh_token';
const REFRESH_REUSE_GRACE_WINDOW_MS = 10_000;

// Used to equalize response timing when an email does not exist, making
// account enumeration via timing harder.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('edu-erp-invalid-account-placeholder', 10);

function hashToken(raw) {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function getAccessSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new AppError(500, 'CONFIG_ERROR', 'JWT_SECRET is not configured.');
  return secret;
}

function getRefreshSecret() {
  const secret = process.env.JWT_REFRESH_SECRET;
  if (!secret) throw new AppError(500, 'CONFIG_ERROR', 'JWT_REFRESH_SECRET is not configured.');
  return secret;
}

function getRefreshTtlDays() {
  const parsed = Number(process.env.REFRESH_TOKEN_TTL_DAYS || 7);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 7;
}

function getRefreshCookieOptions() {
  const days = getRefreshTtlDays();
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth',
    maxAge: days * 24 * 60 * 60 * 1000,
  };
}

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user.id),
      role: user.role,
    },
    getAccessSecret(),
    { expiresIn: process.env.ACCESS_TOKEN_TTL || '15m' }
  );
}

function signRefreshToken(user) {
  const jti = crypto.randomBytes(16).toString('hex');
  return jwt.sign(
    {
      sub: String(user.id),
      jti,
    },
    getRefreshSecret(),
    { expiresIn: `${getRefreshTtlDays()}d` }
  );
}

async function fetchUserWithPermissions(client, whereClause, param) {
  const result = await client.query(
    `SELECT
       u.id,
       u.name,
       u.email,
       u.password_hash,
       u.is_active,
       u.last_login_at,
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
     WHERE ${whereClause}
     GROUP BY u.id, r.id`,
    [param]
  );
  return result.rows[0] || null;
}

function sanitizeUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    isActive: row.is_active,
    lastLoginAt: row.last_login_at,
    roleId: row.role_id,
    role: row.role,
    roleName: row.role_name,
    permissions: row.permissions || [],
  };
}

async function login({ email, password, userAgent, ipAddress }) {
  const normalizedIdentifier = email.trim().toLowerCase();

  return db.withTransaction(async (client) => {
    const userRow = normalizedIdentifier.includes('@')
      ? await fetchUserWithPermissions(client, 'LOWER(u.email) = $1', normalizedIdentifier)
      : await fetchUserWithPermissions(
          client,
          'EXISTS (SELECT 1 FROM student_profiles sp WHERE sp.user_id = u.id AND LOWER(sp.roll_number) = $1)',
          normalizedIdentifier
        );
    if (!userRow) {
      await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email, enrollment number, or password.');
    }

    if (!userRow.is_active) {
      throw new AppError(403, 'ACCOUNT_DISABLED', 'This account has been deactivated.');
    }

    const match = await bcrypt.compare(password, userRow.password_hash);
    if (!match) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    await client.query('UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1', [
      userRow.id,
    ]);

    const accessToken = signAccessToken(userRow);
    const refreshToken = signRefreshToken(userRow);
    const ttlDays = getRefreshTtlDays();
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

    await client.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, user_agent, ip_address)
       VALUES ($1, $2, $3, $4, $5)`,
      [userRow.id, hashToken(refreshToken), expiresAt, userAgent || null, ipAddress || null]
    );

    await recordAudit(client, {
      actorUserId: userRow.id,
      actorRole: userRow.role,
      action: 'AUTH_LOGIN',
      entityType: 'users',
      entityId: userRow.id,
      details: { email: userRow.email },
      ipAddress,
    });

    return {
      accessToken,
      refreshToken,
      user: sanitizeUser(userRow),
    };
  });
}

async function refreshSession({ rawRefreshToken, userAgent, ipAddress }) {
  if (!rawRefreshToken) {
    throw new AppError(401, 'NO_REFRESH_TOKEN', 'Refresh session cookie is missing.');
  }

  let decoded;
  try {
    decoded = jwt.verify(rawRefreshToken, getRefreshSecret());
  } catch {
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh session expired or invalid.');
  }

  const incomingHash = hashToken(rawRefreshToken);

  const outcome = await db.withTransaction(async (client) => {
    const tokenRes = await client.query(
      `SELECT id, user_id, expires_at, revoked_at
       FROM refresh_tokens
       WHERE token_hash = $1
       FOR UPDATE`,
      [incomingHash]
    );

    const stored = tokenRes.rows[0];
    if (!stored || new Date(stored.expires_at) <= new Date()) {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh session revoked or expired.');
    }

    if (Number(decoded.sub) !== stored.user_id) {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Token subject mismatch.');
    }

    const userRow = await fetchUserWithPermissions(client, 'u.id = $1', stored.user_id);
    if (!userRow || !userRow.is_active) {
      throw new AppError(401, 'UNAUTHORIZED', 'Account is inactive or missing.');
    }

    let withinGraceWindow = false;
    if (stored.revoked_at) {
      const revokedAgeMs = Date.now() - new Date(stored.revoked_at).getTime();
      if (revokedAgeMs > REFRESH_REUSE_GRACE_WINDOW_MS) {
        // Reuse outside the concurrent-tab grace window: revoke all active sessions for this user and commit.
        await client.query(
          `UPDATE refresh_tokens
           SET revoked_at = NOW()
           WHERE user_id = $1 AND revoked_at IS NULL`,
          [stored.user_id]
        );
        await recordAudit(client, {
          actorUserId: stored.user_id,
          actorRole: userRow.role,
          action: 'AUTH_REFRESH_REUSE_DETECTED',
          entityType: 'users',
          entityId: stored.user_id,
          details: { tokenId: stored.id, revokedAgeMs },
          ipAddress,
        });
        return { reuseDetected: true };
      }
      withinGraceWindow = true;
    } else {
      // Rotate refresh token atomically
      await client.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1', [stored.id]);
    }

    const newAccessToken = signAccessToken(userRow);
    const newRefreshToken = signRefreshToken(userRow);
    const ttlDays = getRefreshTtlDays();
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

    await client.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, user_agent, ip_address)
       VALUES ($1, $2, $3, $4, $5)`,
      [userRow.id, hashToken(newRefreshToken), expiresAt, userAgent || null, ipAddress || null]
    );

    return {
      reuseDetected: false,
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      user: sanitizeUser(userRow),
      withinGraceWindow,
    };
  });

  if (outcome.reuseDetected) {
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh session revoked or expired.');
  }

  return {
    accessToken: outcome.accessToken,
    refreshToken: outcome.refreshToken,
    user: outcome.user,
  };
}

async function logout({ rawRefreshToken, ipAddress }) {
  if (!rawRefreshToken) return;
  const incomingHash = hashToken(rawRefreshToken);

  await db.withTransaction(async (client) => {
    const res = await client.query(
      `UPDATE refresh_tokens
       SET revoked_at = NOW()
       WHERE token_hash = $1 AND revoked_at IS NULL
       RETURNING user_id`,
      [incomingHash]
    );
    if (res.rowCount > 0) {
      await recordAudit(client, {
        actorUserId: res.rows[0].user_id,
        action: 'AUTH_LOGOUT',
        entityType: 'users',
        entityId: res.rows[0].user_id,
        ipAddress,
      });
    }
  });
}

/**
 * Self-service password rotation for any authenticated user. The caller's
 * current refresh token stays valid; every other active session is revoked.
 * Passwords and hashes are never written to audit details or logs.
 */
async function changePassword({
  userId,
  currentPassword,
  newPassword,
  rawRefreshToken,
  ipAddress,
}) {
  if (typeof currentPassword !== 'string' || currentPassword.trim().length === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'currentPassword is required.', {
      field: 'currentPassword',
    });
  }
  if (typeof newPassword !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'newPassword is required.', {
      field: 'newPassword',
    });
  }

  const current = currentPassword.trim();
  const next = newPassword.trim();
  if (next.length < 6 || next.length > 128) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'newPassword must be between 6 and 128 characters.',
      { field: 'newPassword' }
    );
  }

  const currentTokenHash = rawRefreshToken ? hashToken(rawRefreshToken) : null;

  return db.withTransaction(async (client) => {
    const userRes = await client.query(
      `SELECT u.id, u.password_hash, u.is_active, r.code AS role
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.id = $1
       FOR UPDATE`,
      [userId]
    );

    const user = userRes.rows[0];
    if (!user || !user.is_active) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Authenticated user not found.');
    }

    const match = await bcrypt.compare(current, user.password_hash);
    if (!match) {
      throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
    }

    if (current === next || (await bcrypt.compare(next, user.password_hash))) {
      throw new AppError(
        400,
        'PASSWORD_UNCHANGED',
        'New password must be different from the current password.'
      );
    }

    const passwordHash = await bcrypt.hash(next, 10);

    await client.query(
      'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
      [passwordHash, userId]
    );

    const revoked = await client.query(
      `UPDATE refresh_tokens
       SET revoked_at = NOW()
       WHERE user_id = $1
         AND revoked_at IS NULL
         AND ($2::text IS NULL OR token_hash <> $2)`,
      [userId, currentTokenHash]
    );

    await recordAudit(client, {
      actorUserId: userId,
      actorRole: user.role,
      action: 'PASSWORD_CHANGED',
      entityType: 'users',
      entityId: userId,
      details: {},
      ipAddress,
    });

    return { revokedOtherSessions: revoked.rowCount || 0 };
  });
}

async function getProfile(userId) {
  const userRow = await fetchUserWithPermissions(db, 'u.id = $1', userId);
  if (!userRow) {
    throw new AppError(404, 'USER_NOT_FOUND', 'Authenticated user not found.');
  }
  return sanitizeUser(userRow);
}

module.exports = {
  REFRESH_COOKIE_NAME,
  REFRESH_REUSE_GRACE_WINDOW_MS,
  getRefreshCookieOptions,
  login,
  refreshSession,
  logout,
  changePassword,
  getProfile,
};
