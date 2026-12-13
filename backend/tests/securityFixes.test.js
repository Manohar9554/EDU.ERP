const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const jwt = require('jsonwebtoken');

const db = require('../config/db');
const authService = require('../services/authService');
const studentRouter = require('../routes/student.routes');
const { FACULTY_MASTER } = require('../db/seeds/masterData');

function hashToken(raw) {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function runStudentRoute(method, routePath, role, permissions = []) {
  const prevSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-access-secret-key-for-rbac-suite-32chars';

  const token = jwt.sign(
    { sub: 19, role, name: `${role} User`, email: `${role.toLowerCase()}@college.edu.in` },
    process.env.JWT_SECRET,
    { expiresIn: '5m' }
  );

  // Mock db.query so authenticate() resolves the user + permissions without hitting Postgres
  const originalQuery = db.query;
  db.query = async () => ({
    rowCount: 1,
    rows: [
      {
        id: 19,
        name: `${role} User`,
        email: `${role.toLowerCase()}@college.edu.in`,
        is_active: true,
        role_code: role,
        role_name: role,
        permissions,
      },
    ],
  });

  const clean = () => {
    db.query = originalQuery;
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
  };

  return new Promise((resolve) => {
    const req = {
      method: method.toUpperCase(),
      url: routePath,
      originalUrl: `/api/student${routePath}`,
      headers: { authorization: `Bearer ${token}` },
      params: {},
      query: {},
      body: {},
    };
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        clean();
        resolve({ status: this.statusCode, body });
      },
    };
    studentRouter.handle(req, res, (err) => {
      clean();
      resolve({
        status: err?.status || 500,
        code: err?.code || null,
        message: err?.message || '',
      });
    });
  });
}

test('seed masterData contains zero hardcoded passwords and uses 0000000000 phone placeholders', () => {
  assert.equal(FACULTY_MASTER.length, 23);
  for (const member of FACULTY_MASTER) {
    assert.equal(Object.prototype.hasOwnProperty.call(member, 'password'), false);
    assert.equal(member.phone, '0000000000');
  }

  const envExample = fs.readFileSync(path.resolve(__dirname, '../.env.example'), 'utf8');
  assert.match(envExample, /SEED_ADMIN_PASSWORD=CHANGE_ME/);
  assert.match(envExample, /SEED_HOD_PASSWORD=CHANGE_ME/);
  assert.match(envExample, /SEED_FACULTY_PASSWORD=CHANGE_ME/);
  assert.match(envExample, /SEED_STUDENT_PASSWORD=CHANGE_ME/);
  assert.match(envExample, /JWT_SECRET=CHANGE_ME/);
  assert.doesNotMatch(envExample, /Admin@123|Hod@1234|Faculty@123|Student@123/);
});

test('student routes reject FACULTY and HOD tokens with 403 even with overlapping permissions', async () => {
  const routes = [
    ['GET', '/attendance'],
    ['GET', '/results'],
    ['GET', '/internal-marks'],
    ['GET', '/materials'],
    ['GET', '/materials/1/download'],
  ];

  const generousPermissions = [
    'attendance:read_own',
    'scores:read_own',
    'drive:read',
    'notice:read',
  ];

  for (const role of ['FACULTY', 'HOD']) {
    for (const [method, routePath] of routes) {
      const outcome = await runStudentRoute(method, routePath, role, generousPermissions);
      assert.equal(
        outcome.status,
        403,
        `${role} hitting ${method} /api/student${routePath} expected 403, got ${outcome.status}`
      );
      assert.equal(outcome.code, 'FORBIDDEN');
    }
  }
});

test('refreshSession allows concurrent refresh within 10s grace window and revokes all active tokens on stale replay', async (t) => {
  const prevAccess = process.env.JWT_SECRET;
  const prevRefresh = process.env.JWT_REFRESH_SECRET;
  process.env.JWT_SECRET = 'test-access-secret-key-for-refresh-32chars';
  process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-key-for-refresh-32chars';

  t.after(() => {
    if (prevAccess === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevAccess;
    if (prevRefresh === undefined) delete process.env.JWT_REFRESH_SECRET;
    else process.env.JWT_REFRESH_SECRET = prevRefresh;
  });

  const userId = 25;
  const tab1RawToken = jwt.sign({ sub: userId, type: 'refresh' }, process.env.JWT_REFRESH_SECRET, {
    expiresIn: '7d',
  });
  const otherTabRawToken = jwt.sign({ sub: userId, type: 'refresh', jti: 'other' }, process.env.JWT_REFRESH_SECRET, {
    expiresIn: '7d',
  });

  const state = {
    nextId: 10,
    tokens: [
      {
        id: 1,
        user_id: userId,
        token_hash: hashToken(tab1RawToken),
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        // Revoked 2 seconds ago -> inside 10s grace window
        revoked_at: new Date(Date.now() - 2_000).toISOString(),
      },
      {
        id: 2,
        user_id: userId,
        token_hash: hashToken(otherTabRawToken),
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        revoked_at: null,
      },
    ],
    audits: [],
    txCommits: 0,
  };

  const runSql = async (sql, params = []) => {
    if (sql.includes('FROM refresh_tokens') && sql.includes('WHERE token_hash = $1')) {
      const row = state.tokens.find((tok) => tok.token_hash === params[0]);
      return row ? { rowCount: 1, rows: [row] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('FROM users u') && sql.includes('JOIN roles r ON r.id = u.role_id')) {
      return {
        rowCount: 1,
        rows: [
          {
            id: userId,
            name: 'Mukesh Joshi',
            email: 'student@mpics.edu.in',
            is_active: true,
            role: 'STUDENT',
            role_name: 'Student',
            permissions: ['attendance:read_own'],
          },
        ],
      };
    }
    if (sql.includes('UPDATE refresh_tokens') && sql.includes('WHERE user_id = $1 AND revoked_at IS NULL')) {
      for (const tok of state.tokens) {
        if (tok.user_id === Number(params[0]) && tok.revoked_at === null) {
          tok.revoked_at = new Date().toISOString();
        }
      }
      return { rowCount: 1, rows: [] };
    }
    if (sql.includes('INSERT INTO refresh_tokens')) {
      state.tokens.push({
        id: ++state.nextId,
        user_id: params[0],
        token_hash: params[1],
        expires_at: params[2],
        revoked_at: null,
      });
      return { rowCount: 1, rows: [] };
    }
    if (sql.includes('INSERT INTO audit_logs')) {
      state.audits.push({ action: params[2], details: JSON.parse(params[5]) });
      return { rowCount: 1, rows: [] };
    }
    throw new Error(`Unexpected SQL in refresh test: ${sql}`);
  };

  const txMock = t.mock.method(db, 'withTransaction', async (fn) => {
    const out = await fn({ query: runSql });
    state.txCommits += 1;
    return out;
  });
  t.after(() => txMock.mock.restore());

  // 1. Concurrent tab replay within 10s grace window succeeds & keeps token #2 active
  const graceRes = await authService.refreshSession({
    rawRefreshToken: tab1RawToken,
    userAgent: 'TestBrowser',
    ipAddress: '127.0.0.1',
  });
  assert.ok(graceRes.accessToken);
  assert.ok(graceRes.refreshToken);
  assert.equal(state.tokens.find((tok) => tok.id === 2).revoked_at, null);

  // 2. Age token #1 past the 10s grace window (15s ago): all active tokens for userId get revoked & committed
  state.tokens[0].revoked_at = new Date(Date.now() - (authService.REFRESH_REUSE_GRACE_WINDOW_MS + 5_000)).toISOString();
  const commitsBeforeReplay = state.txCommits;

  await assert.rejects(
    () =>
      authService.refreshSession({
        rawRefreshToken: tab1RawToken,
        userAgent: 'AttackerBrowser',
        ipAddress: '10.0.0.9',
      }),
    (err) => err.status === 401 && err.code === 'INVALID_REFRESH_TOKEN'
  );

  // Ensure transaction committed (not rolled back) and every active token for userId was revoked
  assert.equal(state.txCommits, commitsBeforeReplay + 1);
  assert.equal(
    state.tokens.some((tok) => tok.user_id === userId && tok.revoked_at === null),
    false
  );
  assert.ok(state.audits.some((a) => a.action === 'AUTH_REFRESH_REUSE_DETECTED'));
});
