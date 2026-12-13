const assert = require('node:assert/strict');
const test = require('node:test');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const db = require('../config/db');
const adminRouter = require('../routes/admin.routes');
const adminService = require('../services/adminService');
const { parseStudentImportCsv } = require('../utils/csv');

const HEADER =
  'name,email,roll_number,program_code,semester,division_name,teaching_group_name,phone,admission_batch';

function csvEscape(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function buildCsv(rows, { includeBom = false } = {}) {
  const body = [HEADER, ...rows.map((row) => row.map(csvEscape).join(','))].join('\r\n');
  return includeBom ? `\uFEFF${body}` : body;
}

function buildImportDb({
  existingEmails = [],
  existingRolls = [],
  programs = [
    { id: 1, code: 'BCA', name: 'BCA', total_semesters: 6 },
    { id: 2, code: 'MCA', name: 'MCA', total_semesters: 4 },
  ],
  divisions = [
    { id: 1, program_id: 1, semester: 3, name: 'III-A', admission_batch: null },
    { id: 2, program_id: 1, semester: 3, name: 'III-B', admission_batch: null },
  ],
  teachingGroups = [
    { id: 11, division_id: 1, code: 'B1', group_type: 'LAB_BATCH' },
    { id: 12, division_id: 1, code: 'B2', group_type: 'LAB_BATCH' },
  ],
  terms = [
    { id: 3, academic_year_id: 2, term_type: 'ODD' },
    { id: 4, academic_year_id: 2, term_type: 'EVEN' },
  ],
} = {}) {
  const state = {
    users: [],
    profiles: [],
    enrollments: [],
    promotions: [],
    audits: [],
    failUserInsertAt: null,
    nextUserId: 100,
    nextProfileId: 500,
    nextEnrollmentId: 900,
  };
  const queries = [];

  const runner = {
    async query(sql, params = []) {
      const text = String(sql).replace(/\s+/g, ' ').trim();
      queries.push({ sql: text, params });

      if (text.includes('FROM academic_terms t') && text.includes('WHERE t.is_active = TRUE')) {
        return {
          rowCount: 1,
          rows: [
            {
              id: 3,
              academic_year_id: 2,
              term_type: 'ODD',
              academic_year_label: '2026-27',
            },
          ],
        };
      }

      if (text.startsWith('SELECT id, label FROM academic_years')) {
        return { rowCount: 1, rows: [{ id: 2, label: '2026-27' }] };
      }

      if (text.startsWith('SELECT id, code, name, total_semesters FROM programs')) {
        return { rowCount: programs.length, rows: programs };
      }

      if (text.startsWith('SELECT id, program_id, semester, name, admission_batch FROM divisions')) {
        return { rowCount: divisions.length, rows: divisions };
      }

      if (text.startsWith('SELECT id, division_id, code, group_type FROM teaching_groups')) {
        return { rowCount: teachingGroups.length, rows: teachingGroups };
      }

      if (text.startsWith('SELECT id, academic_year_id, term_type FROM academic_terms')) {
        return { rowCount: terms.length, rows: terms };
      }

      if (text.startsWith('SELECT LOWER(email) AS email FROM users')) {
        return {
          rowCount: existingEmails.length,
          rows: existingEmails.map((email) => ({ email })),
        };
      }

      if (text.startsWith('SELECT UPPER(roll_number) AS roll_number FROM student_profiles')) {
        return {
          rowCount: existingRolls.length,
          rows: existingRolls.map((roll_number) => ({ roll_number })),
        };
      }

      if (text.startsWith('SELECT id, code FROM roles')) {
        return { rowCount: 1, rows: [{ id: 7, code: 'STUDENT' }] };
      }

      if (text.startsWith('INSERT INTO users')) {
        if (state.failUserInsertAt === state.users.length + 1) {
          throw new Error('simulated user insert failure');
        }
        const id = state.nextUserId;
        state.nextUserId += 1;
        const user = {
          id,
          name: params[0],
          email: params[1],
          password_hash: params[2],
          role_id: params[3],
        };
        state.users.push(user);
        return { rowCount: 1, rows: [{ id, name: user.name, email: user.email }] };
      }

      if (text.startsWith('INSERT INTO student_profiles')) {
        const id = state.nextProfileId;
        state.nextProfileId += 1;
        state.profiles.push({
          id,
          user_id: params[0],
          roll_number: params[1],
          program_id: params[2],
          semester: params[3],
          division_id: params[4],
          teaching_group_id: params[5],
          admission_batch: params[6],
          phone: params[7],
        });
        return { rowCount: 1, rows: [{ id }] };
      }

      if (text.startsWith('INSERT INTO student_enrollments')) {
        const id = state.nextEnrollmentId;
        state.nextEnrollmentId += 1;
        state.enrollments.push({
          id,
          student_profile_id: params[0],
          academic_year_id: params[1],
          term_id: params[2],
          program_id: params[3],
          semester: params[4],
          division_id: params[5],
          teaching_group_id: params[6],
          admission_batch: params[7],
          enrollment_status: 'ACTIVE',
          created_by: params[8],
        });
        return { rowCount: 1, rows: [{ id }] };
      }

      if (text.startsWith('INSERT INTO promotion_history')) {
        state.promotions.push({
          student_profile_id: params[0],
          to_enrollment_id: params[1],
          action_type: 'INITIAL_ENROLLMENT',
          to_academic_year_id: params[2],
          to_semester: params[3],
          to_division_id: params[4],
          to_teaching_group_id: params[5],
          reason: params[6],
          approved_by: params[7],
        });
        return { rowCount: 1, rows: [] };
      }

      if (text.startsWith('INSERT INTO audit_logs')) {
        state.audits.push({
          actorUserId: params[0],
          actorRole: params[1],
          action: params[2],
          entityType: params[3],
          entityId: params[4],
          details: params[5],
          ipAddress: params[6],
        });
        return { rowCount: 1, rows: [] };
      }

      throw new Error(`Unexpected SQL in student import test: ${text.slice(0, 120)}`);
    },
  };

  return { runner, state, queries };
}

test('parseStudentImportCsv handles Excel BOM, CRLF, quoted commas, escaped quotes, and embedded newlines', () => {
  const source =
    '\uFEFFname,email,roll_number,program_code,semester,division_name,teaching_group_name,phone,admission_batch\r\n' +
    '"Shah, Aarav","aarav@college.edu.in","26032211001",BCA,3,III-A,B1,9876543210,\r\n' +
    '"Patel ""Isha""","isha@college.edu.in",26032211002,BCA,3,"III-A",B2,,\r\n' +
    '"Multi\nLine",multi@college.edu.in,26032211003,BCA,3,III-A,,,\r\n';

  const parsed = parseStudentImportCsv(source);
  assert.equal(parsed.rows.length, 3);
  assert.equal(parsed.rows[0].values.name, 'Shah, Aarav');
  assert.equal(parsed.rows[1].values.name, 'Patel "Isha"');
  assert.equal(parsed.rows[2].values.name, 'Multi\nLine');
  assert.equal(parsed.rows[0].rowNumber, 2);
});

test('parseStudentImportCsv enforces the 500-row upload cap', () => {
  const rows = Array.from({ length: 501 }, (_, index) => [
    `Student ${index + 1}`,
    `student${index + 1}@college.edu.in`,
    `2603221${String(index + 1).padStart(4, '0')}`,
    'BCA',
    '3',
    'III-A',
    '',
    '',
    '',
  ]);

  assert.throws(
    () => parseStudentImportCsv(buildCsv(rows)),
    (err) => err.status === 400 && err.code === 'CSV_ROW_LIMIT_EXCEEDED'
  );
});

test('previewStudentImportCsv reports in-file duplicates, database duplicates, unknown lookups, and missing roll prefix', async () => {
  const { runner } = buildImportDb({
    existingEmails: ['used@college.edu.in'],
    existingRolls: ['25032211009'],
  });

  const csv = buildCsv(
    [
      ['Shah, Aarav', 'aarav@college.edu.in', '26032211001', 'BCA', '3', 'III-A', 'B1', '9876543210', ''],
      ['Duplicate Email A', 'duplicate@college.edu.in', '26032211002', 'BCA', '3', 'III-A', 'B1', '', ''],
      ['Duplicate Email B', 'duplicate@college.edu.in', '26032211003', 'BCA', '3', 'III-A', 'B1', '', ''],
      ['Duplicate Roll A', 'roll-a@college.edu.in', '26032211004', 'BCA', '3', 'III-A', 'B1', '', ''],
      ['Duplicate Roll B', 'roll-b@college.edu.in', '26032211004', 'BCA', '3', 'III-A', 'B1', '', ''],
      ['Existing Email', 'used@college.edu.in', '26032211005', 'BCA', '3', 'III-A', 'B1', '', ''],
      ['Existing Roll', 'old-roll@college.edu.in', '25032211009', 'BCA', '3', 'III-A', 'B1', '', ''],
      ['Unknown Program', 'unknown-program@college.edu.in', '26032211006', 'XYZ', '3', 'III-A', 'B1', '', ''],
      ['Unknown Division', 'unknown-division@college.edu.in', '26032211007', 'BCA', '3', 'IX-Z', 'B1', '', ''],
      ['No Prefix', 'no-prefix@college.edu.in', 'ABC123', 'BCA', '3', 'III-A', 'B1', '', ''],
    ],
    { includeBom: true }
  );

  const preview = await adminService.previewStudentImportCsv(csv, runner);

  assert.equal(preview.totalRows, 10);
  assert.equal(preview.validCount, 1);
  assert.equal(preview.errorCount, 9);
  assert.equal(preview.rows[0].status, 'VALID');
  assert.equal(preview.rows[0].data.name, 'Shah, Aarav');
  assert.equal(preview.rows[0].data.admissionBatch, '2026-27');
  assert.equal(preview.rows[0].data.termId, 3);

  assert.match(preview.rows[1].errors.join(' '), /Duplicate email "duplicate@college\.edu\.in"/i);
  assert.match(preview.rows[2].errors.join(' '), /Duplicate email "duplicate@college\.edu\.in"/i);
  assert.match(preview.rows[3].errors.join(' '), /Duplicate roll number "26032211004"/i);
  assert.match(preview.rows[4].errors.join(' '), /Duplicate roll number "26032211004"/i);
  assert.match(
    preview.rows[5].errors.join(' '),
    /Email "used@college\.edu\.in" already exists in the system/i
  );
  assert.match(
    preview.rows[6].errors.join(' '),
    /Roll number "25032211009" already exists in the system/i
  );
  assert.match(preview.rows[7].errors.join(' '), /Program code "XYZ" was not found/);
  assert.match(preview.rows[8].errors.join(' '), /Division "IX-Z" was not found/);
  assert.match(preview.rows[9].errors.join(' '), /2-digit year prefix/i);
});

test('importStudentsCsv inserts users, profiles, enrollments, and promotion history in one transaction and audits once', async () => {
  const { runner, state, queries } = buildImportDb();
  const originalWithTx = db.withTransaction;
  db.withTransaction = async (fn) => fn(runner);

  try {
    const result = await adminService.importStudentsCsv(
      buildCsv([
        ['Shah, Aarav', 'aarav@college.edu.in', '26032211001', 'BCA', '3', 'III-A', 'B1', '9876543210', ''],
        ['Isha Patel', 'isha@college.edu.in', '26032211002', 'BCA', '3', 'III-A', 'B2', '', '2026-27'],
      ]),
      { id: 1, role: 'SUPER_ADMIN', ipAddress: '127.0.0.1' }
    );

    assert.equal(result.importedCount, 2);
    assert.equal(result.usedSharedPassword, false);
    assert.equal(result.credentials.length, 2);
    assert.equal(result.credentials[0].rollNumber, '26032211001');
    assert.equal(result.credentials[0].temporaryPassword.length, 12);
    assert.equal(result.credentials[1].temporaryPassword.length, 12);

    assert.equal(state.users.length, 2);
    assert.equal(state.profiles.length, 2);
    assert.equal(state.enrollments.length, 2);
    assert.equal(state.promotions.length, 2);
    assert.equal(state.audits.length, 1);

    for (let index = 0; index < result.credentials.length; index += 1) {
      const credential = result.credentials[index];
      const user = state.users[index];
      assert.equal(user.email, credential.email);
      assert.notEqual(user.password_hash, credential.temporaryPassword);
      assert.match(user.password_hash, /^\$2[aby]\$10\$/);
      assert.equal(await bcrypt.compare(credential.temporaryPassword, user.password_hash), true);
      assert.equal(state.profiles[index].admission_batch, '2026-27');
      assert.equal(state.enrollments[index].enrollment_status, 'ACTIVE');
      assert.equal(state.enrollments[index].term_id, 3);
      assert.equal(state.enrollments[index].academic_year_id, 2);
      assert.equal(state.promotions[index].action_type, 'INITIAL_ENROLLMENT');
    }

    const audit = state.audits[0];
    assert.equal(audit.action, 'STUDENTS_BULK_IMPORTED');
    const details = JSON.parse(audit.details);
    assert.deepEqual(details, {
      count: 2,
      batches: ['2026-27'],
      programCodes: ['BCA'],
    });

    const auditText = JSON.stringify(audit);
    for (const credential of result.credentials) {
      assert.equal(auditText.includes(credential.temporaryPassword), false);
    }
    assert.equal(/\$2[aby]\$10\$/.test(auditText), false);

    // A single summary audit insert, never one per student.
    assert.equal(
      queries.filter((entry) => entry.sql.startsWith('INSERT INTO audit_logs')).length,
      1
    );
  } finally {
    db.withTransaction = originalWithTx;
  }
});

test('importStudentsCsv uses one shared initial password and omits the credentials array', async () => {
  const { runner, state, queries } = buildImportDb();
  const originalWithTx = db.withTransaction;
  db.withTransaction = async (fn) => fn(runner);

  try {
    const result = await adminService.importStudentsCsv(
      buildCsv([
        ['Shared Aarav', 'shared-aarav@college.edu.in', '26032212001', 'BCA', '3', 'III-A', 'B1', '', ''],
        ['Shared Isha', 'shared-isha@college.edu.in', '26032212002', 'BCA', '3', 'III-A', 'B2', '', ''],
      ]),
      { id: 1, role: 'SUPER_ADMIN', ipAddress: '127.0.0.1' },
      { defaultPassword: 'edu001' }
    );

    assert.equal(result.importedCount, 2);
    assert.equal(result.usedSharedPassword, true);
    assert.equal(result.credentials, undefined);

    assert.equal(state.users.length, 2);
    for (const user of state.users) {
      assert.equal(await bcrypt.compare('edu001', user.password_hash), true);
      assert.notEqual(user.password_hash, 'edu001');
    }

    const audit = state.audits[0];
    assert.equal(audit.action, 'STUDENTS_BULK_IMPORTED');
    assert.equal(JSON.parse(audit.details).count, 2);
    const auditText = JSON.stringify(audit);
    assert.equal(auditText.includes('edu001'), false);
    assert.equal(/\$2[aby]\$10\$/.test(auditText), false);
    assert.equal(
      queries.filter((entry) => entry.sql.startsWith('INSERT INTO audit_logs')).length,
      1
    );
  } finally {
    db.withTransaction = originalWithTx;
  }
});

test('importStudentsCsv rejects a shared initial password shorter than 6 characters', async () => {
  const { runner, state, queries } = buildImportDb();
  const originalWithTx = db.withTransaction;
  db.withTransaction = async (fn) => fn(runner);

  try {
    await assert.rejects(
      adminService.importStudentsCsv(
        buildCsv([['Short Password', 'short@college.edu.in', '26032212003', 'BCA', '3', 'III-A', 'B1', '', '']]),
        { id: 1, role: 'SUPER_ADMIN', ipAddress: '127.0.0.1' },
        { defaultPassword: '12345' }
      ),
      (err) => err.status === 400 && err.code === 'INVALID_DEFAULT_PASSWORD'
    );

    assert.equal(state.users.length, 0);
    assert.equal(
      queries.some((entry) => entry.sql.startsWith('INSERT INTO users')),
      false
    );
  } finally {
    db.withTransaction = originalWithTx;
  }
});

test('importStudentsCsv aborts before any insert when validation has an error', async () => {
  const { runner, state, queries } = buildImportDb();
  const originalWithTx = db.withTransaction;
  db.withTransaction = async (fn) => fn(runner);

  try {
    await assert.rejects(
      adminService.importStudentsCsv(
        buildCsv([['Unknown', 'unknown@college.edu.in', '26032211001', 'XYZ', '3', '', '', '', '']]),
        { id: 1, role: 'SUPER_ADMIN', ipAddress: '127.0.0.1' }
      ),
      (err) =>
        err.status === 400 &&
        err.code === 'STUDENT_IMPORT_VALIDATION_FAILED' &&
        err.details?.errorCount === 1 &&
        err.details?.rows?.[0]?.errors?.length > 0
    );

    assert.equal(state.users.length, 0);
    assert.equal(state.profiles.length, 0);
    assert.equal(state.enrollments.length, 0);
    assert.equal(state.promotions.length, 0);
    assert.equal(state.audits.length, 0);
    assert.equal(
      queries.some((entry) => entry.sql.startsWith('INSERT INTO users')),
      false
    );
  } finally {
    db.withTransaction = originalWithTx;
  }
});

test('importStudentsCsv relies on db.withTransaction so a mid-import failure rolls everything back', async () => {
  const { runner, state } = buildImportDb();
  state.failUserInsertAt = 2;

  const originalWithTx = db.withTransaction;
  db.withTransaction = async (fn) => {
    const snapshot = JSON.parse(JSON.stringify(state));
    try {
      return await fn(runner);
    } catch (err) {
      Object.assign(state, snapshot);
      throw err;
    }
  };

  try {
    await assert.rejects(
      adminService.importStudentsCsv(
        buildCsv([
          ['Aarav Shah', 'aarav@college.edu.in', '26032211001', 'BCA', '3', 'III-A', 'B1', '', ''],
          ['Isha Patel', 'isha@college.edu.in', '26032211002', 'BCA', '3', 'III-A', 'B2', '', ''],
        ]),
        { id: 1, role: 'SUPER_ADMIN', ipAddress: '127.0.0.1' }
      ),
      /simulated user insert failure/
    );

    assert.equal(state.users.length, 0);
    assert.equal(state.profiles.length, 0);
    assert.equal(state.enrollments.length, 0);
    assert.equal(state.promotions.length, 0);
    assert.equal(state.audits.length, 0);
  } finally {
    db.withTransaction = originalWithTx;
  }
});

function runAdminRoute(routePath, role, permissions) {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-access-secret-key-for-student-import-tests';

  const token = jwt.sign(
    { sub: 19, role, name: `${role} User`, email: `${role.toLowerCase()}@college.edu.in` },
    process.env.JWT_SECRET,
    { expiresIn: '5m' }
  );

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
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  };

  return new Promise((resolve) => {
    const req = {
      method: 'POST',
      url: routePath,
      originalUrl: `/api/admin${routePath}`,
      headers: { authorization: `Bearer ${token}` },
      params: {},
      query: {},
      body: {},
      ip: '127.0.0.1',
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

    adminRouter.handle(req, res, (err) => {
      clean();
      resolve({
        status: err?.status || 500,
        code: err?.code || null,
        message: err?.message || '',
      });
    });
  });
}

test('bulk student import routes reject callers without user:create with 403', async () => {
  for (const [role, permissions] of [
    ['FACULTY', ['user:read']],
    ['HOD', []],
    ['STUDENT', ['scores:read_own']],
  ]) {
    for (const routePath of ['/students/import/preview', '/students/import']) {
      const outcome = await runAdminRoute(routePath, role, permissions);
      assert.equal(outcome.status, 403, `${role} hitting ${routePath} should be forbidden`);
      assert.equal(outcome.code, 'FORBIDDEN');
      assert.match(outcome.message, /user:create/);
    }
  }
});
