const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const bcrypt = require('bcryptjs');

const db = require('../config/db');
const authRouter = require('../routes/auth.routes');
const authService = require('../services/authService');

const CURRENT_PASSWORD = 'OldPass#17';
const NEW_PASSWORD = 'NewPass#28';
const REFRESH_TOKEN = 'raw-refresh-token-for-change-password-tests';

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function buildAuthDb({
  password = CURRENT_PASSWORD,
  isActive = true,
  role = 'STUDENT',
  revokedCount = 2,
} = {}) {
  const state = {
    userUpdates: [],
    tokenRevokes: [],
    audits: [],
  };
  const passwordHash = bcrypt.hashSync(password, 4);

  const runner = {
    async query(sql, params = []) {
      const text = String(sql).replace(/\s+/g, ' ').trim();

      if (text.startsWith('SELECT u.id, u.password_hash, u.is_active, r.code AS role')) {
        return {
          rowCount: 1,
          rows: [{ id: 41, password_hash: passwordHash, is_active: isActive, role }],
        };
      }

      if (text.startsWith('UPDATE users SET password_hash')) {
        state.userUpdates.push({ sql: text, params });
        return { rowCount: 1, rows: [] };
      }

      if (text.startsWith('UPDATE refresh_tokens')) {
        state.tokenRevokes.push({ sql: text, params });
        return { rowCount: revokedCount, rows: [] };
      }

      if (text.startsWith('INSERT INTO audit_logs')) {
        state.audits.push({ sql: text, params });
        return { rowCount: 1, rows: [] };
      }

      throw new Error(`Unexpected SQL in change-password test: ${text.slice(0, 140)}`);
    },
  };

  return { runner, state, passwordHash };
}

async function withMockedTransaction(runner, fn) {
  const original = db.withTransaction;
  db.withTransaction = async (callback) => callback(runner);
  try {
    return await fn();
  } finally {
    db.withTransaction = original;
  }
}

test('changePassword verifies the current password, stores a new bcrypt hash, revokes other sessions, and audits without secrets', async () => {
  const { runner, state } = buildAuthDb();

  const outcome = await withMockedTransaction(runner, () =>
    authService.changePassword({
      userId: 41,
      currentPassword: CURRENT_PASSWORD,
      newPassword: NEW_PASSWORD,
      rawRefreshToken: REFRESH_TOKEN,
      ipAddress: '127.0.0.1',
    })
  );

  assert.equal(outcome.revokedOtherSessions, 2);
  assert.equal(state.userUpdates.length, 1);
  assert.equal(state.userUpdates[0].params[1], 41);
  assert.notEqual(state.userUpdates[0].params[0], NEW_PASSWORD);
  assert.equal(await bcrypt.compare(NEW_PASSWORD, state.userUpdates[0].params[0]), true);
  assert.match(state.userUpdates[0].params[0], /^\$2[aby]\$/);

  assert.equal(state.tokenRevokes.length, 1);
  assert.match(state.tokenRevokes[0].sql, /token_hash <> \$2/);
  assert.deepEqual(state.tokenRevokes[0].params, [41, sha256(REFRESH_TOKEN)]);

  assert.equal(state.audits.length, 1);
  const audit = state.audits[0];
  assert.equal(audit.params[0], 41);
  assert.equal(audit.params[1], 'STUDENT');
  assert.equal(audit.params[2], 'PASSWORD_CHANGED');
  assert.equal(audit.params[3], 'users');
  assert.equal(audit.params[4], '41');
  assert.equal(audit.params[5], '{}');
  assert.equal(audit.params[6], '127.0.0.1');

  const auditSerialized = JSON.stringify(state.audits);
  assert.equal(JSON.stringify(state).includes(CURRENT_PASSWORD), false);
  assert.equal(JSON.stringify(state).includes(NEW_PASSWORD), false);
  assert.equal(auditSerialized.includes(NEW_PASSWORD), false);
  assert.equal(/\$2[aby]\$/.test(auditSerialized), false);
});

test('changePassword rejects a wrong current password without writing anything', async () => {
  const { runner, state } = buildAuthDb();

  await assert.rejects(
    withMockedTransaction(runner, () =>
      authService.changePassword({
        userId: 41,
        currentPassword: 'WrongPass#1',
        newPassword: NEW_PASSWORD,
        rawRefreshToken: REFRESH_TOKEN,
        ipAddress: '127.0.0.1',
      })
    ),
    (err) => err.status === 400 && err.code === 'INVALID_CURRENT_PASSWORD'
  );

  assert.equal(state.userUpdates.length, 0);
  assert.equal(state.tokenRevokes.length, 0);
  assert.equal(state.audits.length, 0);
});

test('changePassword rejects a new password that matches the current password', async () => {
  const { runner, state } = buildAuthDb();

  await assert.rejects(
    withMockedTransaction(runner, () =>
      authService.changePassword({
        userId: 41,
        currentPassword: CURRENT_PASSWORD,
        newPassword: CURRENT_PASSWORD,
        rawRefreshToken: REFRESH_TOKEN,
        ipAddress: '127.0.0.1',
      })
    ),
    (err) => err.status === 400 && err.code === 'PASSWORD_UNCHANGED'
  );

  assert.equal(state.userUpdates.length, 0);
  assert.equal(state.audits.length, 0);
});

test('changePassword rejects a new password shorter than 6 characters before opening a transaction', async () => {
  const { runner, state } = buildAuthDb();
  const original = db.withTransaction;
  let transactionOpened = false;
  db.withTransaction = async (callback) => {
    transactionOpened = true;
    return callback(runner);
  };

  try {
    await assert.rejects(
      authService.changePassword({
        userId: 41,
        currentPassword: CURRENT_PASSWORD,
        newPassword: '12345',
        rawRefreshToken: REFRESH_TOKEN,
        ipAddress: '127.0.0.1',
      }),
      (err) => err.status === 400 && err.code === 'VALIDATION_ERROR'
    );
  } finally {
    db.withTransaction = original;
  }

  assert.equal(transactionOpened, false);
  assert.equal(state.userUpdates.length, 0);
});

test('POST /api/auth/change-password requires authentication', async () => {
  const outcome = await new Promise((resolve) => {
    const req = {
      method: 'POST',
      url: '/change-password',
      originalUrl: '/api/auth/change-password',
      headers: {},
      params: {},
      query: {},
      body: { currentPassword: CURRENT_PASSWORD, newPassword: NEW_PASSWORD },
      ip: '127.0.0.1',
    };
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        resolve({ status: this.statusCode, body });
      },
    };

    authRouter.handle(req, res, (err) => {
      resolve({ status: err?.status || 500, code: err?.code || null, message: err?.message || '' });
    });
  });

  assert.equal(outcome.status, 401);
  assert.equal(outcome.code, 'UNAUTHORIZED');
  assert.match(outcome.message, /Authentication required/i);
});
