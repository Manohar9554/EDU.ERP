const assert = require('node:assert/strict');
const test = require('node:test');
const db = require('../config/db');
const { deriveBatchFromRollNumber } = require('../utils/batchScope');
const { buildQrScanLimiter } = require('../middleware/rateLimit');
const { listAuditLogs } = require('../services/adminService');
const { listFaculty } = require('../services/hodFacultyService');
const { getEffectiveWorkloadRule, upsertWorkloadSettings } = require('../services/workloadSettingsService');

test('deriveBatchFromRollNumber is generic across prefixes (23 -> 2023-24, 26 -> 2026-27) and never guesses invalid prefixes', () => {
  assert.equal(deriveBatchFromRollNumber('23032211001'), '2023-24');
  assert.equal(deriveBatchFromRollNumber('24032211046'), '2024-25');
  assert.equal(deriveBatchFromRollNumber('25032211001'), '2025-26');
  assert.equal(deriveBatchFromRollNumber('26032211005'), '2026-27');
  assert.equal(deriveBatchFromRollNumber('T26032211001'), null);
  assert.equal(deriveBatchFromRollNumber('ABC123'), null);
  assert.equal(deriveBatchFromRollNumber('2'), null);
  assert.equal(deriveBatchFromRollNumber(''), null);
  assert.equal(deriveBatchFromRollNumber(null), null);
  assert.equal(deriveBatchFromRollNumber(undefined), null);
});

test('workloadSettingsService validates bounds, updates configurable cap, and audits changes', async () => {
  const originalQuery = db.query;
  const originalWithTx = db.withTransaction;

  db.query = async () => ({
    rowCount: 1,
    rows: [
      {
        id: 2,
        department_id: 1,
        default_max_weekly_hours: 20,
        enforce_hard_cap: false,
        department_code: 'CS',
        department_name: 'Computer Studies',
        updated_at: '2026-12-13T00:00:00Z',
      },
    ],
  });

  try {
    const rule = await getEffectiveWorkloadRule(db, 1);
    assert.equal(rule.defaultMaxWeeklyHours, 20);
    assert.equal(rule.enforceHardCap, false);
    assert.equal(rule.departmentId, 1);
  } finally {
    db.query = originalQuery;
  }

  await assert.rejects(
    () =>
      upsertWorkloadSettings(
        { departmentId: null, defaultMaxWeeklyHours: 0, enforceHardCap: true },
        { id: 1, role: 'SUPER_ADMIN', ipAddress: '127.0.0.1' }
      ),
    (err) => err.status === 400 && err.code === 'VALIDATION_ERROR'
  );

  const audits = [];
  db.withTransaction = async (fn) =>
    fn({
      async query(sql, params) {
        if (sql.includes('SELECT id FROM workload_settings WHERE department_id IS NULL')) {
          return { rowCount: 1, rows: [{ id: 1 }] };
        }
        if (sql.includes('UPDATE workload_settings')) {
          return {
            rowCount: 1,
            rows: [
              {
                id: 1,
                department_id: null,
                default_max_weekly_hours: params[0],
                enforce_hard_cap: params[1],
                updated_at: '2026-12-13T00:00:00Z',
              },
            ],
          };
        }
        if (sql.includes('INSERT INTO audit_logs')) {
          audits.push({ action: params[2], details: JSON.parse(params[5]) });
          return { rowCount: 1, rows: [] };
        }
        return { rowCount: 0, rows: [] };
      },
    });

  try {
    const saved = await upsertWorkloadSettings(
      { departmentId: null, defaultMaxWeeklyHours: 22, enforceHardCap: true },
      { id: 1, role: 'SUPER_ADMIN', ipAddress: '127.0.0.1' }
    );
    assert.equal(saved.defaultMaxWeeklyHours, 22);
    assert.equal(saved.enforceHardCap, true);
    assert.equal(audits[0].action, 'WORKLOAD_SETTINGS_UPDATED');
    assert.equal(audits[0].details.defaultMaxWeeklyHours, 22);
  } finally {
    db.withTransaction = originalWithTx;
  }
});

test('hodFacultyService.listFaculty passes activeTerm.id to scope workload to active term only', async () => {
  const originalQuery = db.query;
  const seenQueries = [];

  db.query = async (sql, params = []) => {
    seenQueries.push({ sql, params });
    if (sql.includes('FROM departments d')) {
      return { rowCount: 1, rows: [{ id: 1 }] };
    }
    if (sql.includes('FROM academic_terms t')) {
      return {
        rowCount: 1,
        rows: [
          {
            id: 3,
            academic_year_id: 2,
            academic_year_label: '2026-27',
            term_type: 'ODD',
            starts_on: '2026-07-01',
            ends_on: '2026-12-31',
            is_active: true,
          },
        ],
      };
    }
    if (sql.includes('FROM workload_settings ws')) {
      return {
        rowCount: 1,
        rows: [{ id: 1, department_id: null, default_max_weekly_hours: 18, enforce_hard_cap: true }],
      };
    }
    if (sql.includes('FROM users u') && sql.includes('ca.term_id = $2')) {
      return {
        rowCount: 1,
        rows: [
          {
            id: 19,
            name: 'Nilesh B. Patel',
            email: 'nilesh.patel@college.edu.in',
            is_active: true,
            short_code: 'NBP',
            designation: 'Assistant Professor',
            max_weekly_hours: 18,
            phone: '0000000000',
            allocated_hours: 6,
            allocation_count: 2,
          },
        ],
      };
    }
    return { rowCount: 0, rows: [] };
  };

  try {
    const payload = await listFaculty(17, '');
    assert.equal(payload.activeTerm.id, 3);
    assert.equal(payload.workloadRule.defaultMaxWeeklyHours, 18);
    assert.equal(payload.faculty[0].allocatedHours, 6);
    const facQuery = seenQueries.find((q) => q.sql.includes('ca.term_id = $2'));
    assert.ok(facQuery);
    assert.deepEqual(facQuery.params, [1, 3]);
  } finally {
    db.query = originalQuery;
  }
});

test('buildQrScanLimiter rate limits repeated scans per student without blocking other students on shared Wi-Fi', () => {
  const limiter = buildQrScanLimiter({
    QR_SCAN_RATE_LIMIT_WINDOW_MINUTES: '1',
    QR_SCAN_RATE_LIMIT_MAX: '2',
  });

  const makeRes = () => ({
    headers: {},
    setHeader(k, v) {
      this.headers[k] = v;
    },
  });

  const run = (userId, ip = '192.168.1.10') =>
    new Promise((resolve) => {
      const res = makeRes();
      limiter({ user: { id: userId }, ip }, res, (err) => resolve({ err, res }));
    });

  return (async () => {
    const s1a = await run(10);
    const s1b = await run(10);
    const s1c = await run(10);
    const s2a = await run(11);

    assert.equal(s1a.err, undefined);
    assert.equal(s1b.err, undefined);
    assert.equal(s1c.err.status, 429);
    assert.equal(s1c.err.code, 'TOO_MANY_QR_ATTEMPTS');
    assert.ok(s1c.res.headers['Retry-After']);
    // Different student on same Wi-Fi IP is unaffected.
    assert.equal(s2a.err, undefined);
  })();
});

test('listAuditLogs applies action, entityType, actorRole, and search query filters cleanly', async () => {
  const originalQuery = db.query;
  const captured = [];

  db.query = async (sql, params = []) => {
    captured.push({ sql, params });
    if (sql.includes('ARRAY_AGG(DISTINCT action')) {
      return {
        rowCount: 1,
        rows: [{ actions: ['USER_CREATED'], entity_types: ['users'], actor_roles: ['SUPER_ADMIN'] }],
      };
    }
    return {
      rowCount: 1,
      rows: [{ id: 1, action: 'USER_CREATED', entity_type: 'users', actor_role: 'SUPER_ADMIN', details: {} }],
    };
  };

  try {
    const res = await listAuditLogs({
      limit: 50,
      action: 'USER_CREATED',
      entityType: 'users',
      actorRole: 'SUPER_ADMIN',
      q: 'demo',
    });
    assert.equal(res.auditLogs.length, 1);
    assert.deepEqual(res.filters.actions, ['USER_CREATED']);
    const listCall = captured.find((c) => c.sql.includes('FROM audit_logs a'));
    assert.deepEqual(listCall.params, ['USER_CREATED', 'users', 'SUPER_ADMIN', '%demo%', 50]);
  } finally {
    db.query = originalQuery;
  }
});
