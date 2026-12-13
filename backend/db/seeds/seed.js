require('dotenv').config();

const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { withTransaction, pool, checkConnection } = require('../../config/db');
const { COURSE_MASTER, FACULTY_MASTER } = require('./masterData');

const ROLES = [
  {
    code: 'SUPER_ADMIN',
    name: 'Super Admin',
    description: 'IT & System Administration: manages institutions, programs, subjects, users, RBAC, and allocations.',
  },
  {
    code: 'PRINCIPAL',
    name: 'Principal',
    description: 'Executive governance: read-only college-wide KPIs, reports, and approval workflows.',
  },
  {
    code: 'HOD',
    name: 'Head of Department',
    description: 'Department oversight: faculty workloads, timetable verification, and marks verification.',
  },
  {
    code: 'FACULTY',
    name: 'Faculty',
    description: 'Classroom & lab execution: attendance marking, scores entry, and study material uploads.',
  },
  {
    code: 'STUDENT',
    name: 'Student',
    description: 'Student portal: read-only attendance, exam results, study materials, and personal profile.',
  },
];

const PERMISSIONS = [
  // Admin overview & RBAC
  { code: 'admin:overview:read', resource: 'admin', action: 'overview_read', description: 'View Admin dashboard overview KPIs' },
  { code: 'rbac:read', resource: 'rbac', action: 'read', description: 'View roles and permission matrix' },
  { code: 'rbac:manage', resource: 'rbac', action: 'manage', description: 'Update role permission mappings' },

  // Academic configuration & master data
  { code: 'department:read', resource: 'department', action: 'read', description: 'View departments' },
  { code: 'department:create', resource: 'department', action: 'create', description: 'Create departments' },
  { code: 'department:update', resource: 'department', action: 'update', description: 'Update departments & assign HOD' },
  { code: 'department:delete', resource: 'department', action: 'delete', description: 'Delete departments' },

  { code: 'academic_year:read', resource: 'academic_year', action: 'read', description: 'View academic years' },
  { code: 'academic_year:create', resource: 'academic_year', action: 'create', description: 'Create academic years' },
  { code: 'academic_year:update', resource: 'academic_year', action: 'update', description: 'Update or activate academic years' },
  { code: 'academic_year:delete', resource: 'academic_year', action: 'delete', description: 'Delete academic years' },
  { code: 'term:manage', resource: 'term', action: 'manage', description: 'Switch the active academic term' },

  { code: 'program:read', resource: 'program', action: 'read', description: 'View programs' },
  { code: 'program:create', resource: 'program', action: 'create', description: 'Create programs' },
  { code: 'program:update', resource: 'program', action: 'update', description: 'Update programs' },
  { code: 'program:delete', resource: 'program', action: 'delete', description: 'Delete programs' },

  { code: 'division:read', resource: 'division', action: 'read', description: 'View divisions and teaching groups' },
  { code: 'division:create', resource: 'division', action: 'create', description: 'Create divisions and teaching groups' },
  { code: 'division:update', resource: 'division', action: 'update', description: 'Update divisions and teaching groups' },
  { code: 'division:delete', resource: 'division', action: 'delete', description: 'Delete divisions and teaching groups' },

  { code: 'subject:read', resource: 'subject', action: 'read', description: 'View subjects' },
  { code: 'subject:create', resource: 'subject', action: 'create', description: 'Create subjects' },
  { code: 'subject:update', resource: 'subject', action: 'update', description: 'Update subjects' },
  { code: 'subject:delete', resource: 'subject', action: 'delete', description: 'Delete subjects' },

  // Users & class allocations
  { code: 'user:read', resource: 'user', action: 'read', description: 'View user accounts and profiles' },
  { code: 'user:create', resource: 'user', action: 'create', description: 'Create user accounts' },
  { code: 'user:update', resource: 'user', action: 'update', description: 'Update user accounts and roles' },
  { code: 'user:delete', resource: 'user', action: 'delete', description: 'Deactivate or delete user accounts' },

  { code: 'allocation:read', resource: 'allocation', action: 'read', description: 'View class allocations' },
  { code: 'allocation:create', resource: 'allocation', action: 'create', description: 'Assign faculty to subject and division/group' },
  { code: 'allocation:update', resource: 'allocation', action: 'update', description: 'Update class allocations' },
  { code: 'allocation:delete', resource: 'allocation', action: 'delete', description: 'Remove class allocations' },

  // Audit & governance
  { code: 'audit:read', resource: 'audit', action: 'read', description: 'View audit logs' },
  { code: 'analytics:principal:read', resource: 'analytics', action: 'principal_read', description: 'View executive college analytics' },
  { code: 'analytics:hod:read', resource: 'analytics', action: 'hod_read', description: 'View department workload and reports' },
  { code: 'approval:hod_requests', resource: 'approval', action: 'hod_requests', description: 'Approve or reject HOD requests' },

  // Academic execution (strictly blocked from SUPER_ADMIN)
  { code: 'attendance:mark', resource: 'attendance', action: 'mark', description: 'Mark classroom/lab attendance' },
  { code: 'attendance:read_own', resource: 'attendance', action: 'read_own', description: 'View own attendance records' },
  { code: 'scores:manage', resource: 'scores', action: 'manage', description: 'Enter or edit internal exam marks' },
  { code: 'scores:verify', resource: 'scores', action: 'verify', description: 'Verify submitted exam marks' },
  { code: 'scores:read_own', resource: 'scores', action: 'read_own', description: 'View own exam results' },

  // Materials & notices
  { code: 'drive:manage', resource: 'drive', action: 'manage', description: 'Manage folders and upload study materials' },
  { code: 'drive:read', resource: 'drive', action: 'read', description: 'Browse and download study materials' },
  { code: 'notice:create', resource: 'notice', action: 'create', description: 'Publish notices' },
  { code: 'notice:read', resource: 'notice', action: 'read', description: 'Read notices' },
  { code: 'notice:update', resource: 'notice', action: 'update', description: 'Edit department notices' },
  { code: 'notice:delete', resource: 'notice', action: 'delete', description: 'Remove department notices' },
  { code: 'approval:request', resource: 'approval', action: 'request', description: 'Submit department requests for Principal approval' },

  // HOD workspace execution
  { code: 'timetable:read', resource: 'timetable', action: 'read', description: 'View department timetable slots' },
  { code: 'timetable:create', resource: 'timetable', action: 'create', description: 'Create timetable slots' },
  { code: 'timetable:update', resource: 'timetable', action: 'update', description: 'Update timetable slots' },
  { code: 'timetable:delete', resource: 'timetable', action: 'delete', description: 'Remove draft timetable slots' },
  { code: 'timetable:publish', resource: 'timetable', action: 'publish', description: 'Publish the department timetable' },
  { code: 'attendance:read', resource: 'attendance', action: 'read', description: 'Monitor department attendance records' },
  { code: 'attendance:approve', resource: 'attendance', action: 'approve', description: 'Approve or reject attendance corrections' },
  { code: 'leave:read', resource: 'leave', action: 'read', description: 'View faculty leave requests' },
  { code: 'leave:approve', resource: 'leave', action: 'approve', description: 'Approve or reject faculty leave requests' },
  { code: 'scores:import', resource: 'scores', action: 'import', description: 'Import internal marks from CSV/XLSX' },
];

// SUPER_ADMIN intentionally has NO attendance:mark, scores:manage, or scores:verify.
const ROLE_PERMISSION_MAP = {
  SUPER_ADMIN: [
    'admin:overview:read',
    'rbac:read',
    'rbac:manage',
    'department:read', 'department:create', 'department:update', 'department:delete',
    'academic_year:read', 'academic_year:create', 'academic_year:update', 'academic_year:delete',
    'term:manage',
    'program:read', 'program:create', 'program:update', 'program:delete',
    'division:read', 'division:create', 'division:update', 'division:delete',
    'subject:read', 'subject:create', 'subject:update', 'subject:delete',
    'user:read', 'user:create', 'user:update', 'user:delete',
    'allocation:read', 'allocation:create', 'allocation:update', 'allocation:delete',
    'audit:read',
    'notice:create', 'notice:read',
  ],
  PRINCIPAL: [
    'department:read',
    'academic_year:read',
    'program:read',
    'division:read',
    'subject:read',
    'user:read',
    'allocation:read',
    'analytics:principal:read',
    'approval:hod_requests',
    'notice:create', 'notice:read',
  ],
  HOD: [
    'department:read',
    'academic_year:read',
    'program:read',
    'division:read', 'division:update', 'division:create', 'division:delete',
    'subject:read', 'subject:create', 'subject:update', 'subject:delete',
    'user:read', 'user:create', 'user:update',
    'allocation:read', 'allocation:create', 'allocation:update', 'allocation:delete',
    'analytics:hod:read',
    'scores:verify', 'scores:import',
    'notice:create', 'notice:read', 'notice:update', 'notice:delete',
    'approval:request',
    'timetable:read', 'timetable:create', 'timetable:update', 'timetable:delete', 'timetable:publish',
    'attendance:read', 'attendance:mark', 'attendance:approve',
    'leave:read', 'leave:approve',
    'drive:read', 'drive:manage',
  ],
  FACULTY: [
    'academic_year:read',
    'program:read',
    'division:read',
    'subject:read',
    'allocation:read',
    'attendance:mark',
    'scores:manage',
    'drive:manage', 'drive:read',
    'notice:create', 'notice:read',
  ],
  STUDENT: [
    'academic_year:read',
    'program:read',
    'division:read',
    'subject:read',
    'attendance:read_own',
    'scores:read_own',
    'drive:read',
    'notice:read',
  ],
};

/** Deterministic uniform [0, 1) hash so demo attendance matches the planned rates. */
function seededUnit(seed) {
  let n = seed | 0;
  n = Math.imul(n ^ (n >>> 15), 2246822507);
  n = Math.imul(n ^ (n >>> 13), 3266489909);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function isPlaceholderSecret(value) {
  const normalized = String(value || '').trim().toUpperCase();
  return !normalized || normalized.includes('CHANGE_ME') || normalized.includes('CHANGE-ME');
}

function requireEnv(name) {
  const value = String(process.env[name] || '').trim();
  if (isPlaceholderSecret(value)) {
    throw new Error(
      `Missing or placeholder environment variable: ${name}. Copy backend/.env.example to backend/.env and replace CHANGE_ME values.`
    );
  }
  return value;
}

function optionalSeedEnv(name) {
  const value = String(process.env[name] || '').trim();
  return isPlaceholderSecret(value) ? null : value;
}

function generateRandomPassword() {
  return crypto.randomBytes(12).toString('base64url');
}

async function seed() {
  if (process.env.NODE_ENV === 'production' && process.env.SEED_ALLOW_PRODUCTION !== 'true') {
    throw new Error(
      'Refusing to run the development seed in production. Set SEED_ALLOW_PRODUCTION=true only if you understand that demo accounts and passwords will be reset.'
    );
  }

  await checkConnection();

  const adminName = process.env.SEED_ADMIN_NAME || 'System Super Admin';
  const adminEmail = (process.env.SEED_ADMIN_EMAIL || 'admin@mpics.edu.in').toLowerCase();
  const adminPassword = requireEnv('SEED_ADMIN_PASSWORD');
  const studentPassword = requireEnv('SEED_STUDENT_PASSWORD');
  const envHodPassword = optionalSeedEnv('SEED_HOD_PASSWORD');
  const envFacultyPassword = optionalSeedEnv('SEED_FACULTY_PASSWORD');
  const generatedCredentials = [];

  const result = await withTransaction(async (client) => {
    const roleIds = {};
    for (const r of ROLES) {
      const res = await client.query(
        `INSERT INTO roles (code, name, description)
         VALUES ($1, $2, $3)
         ON CONFLICT (code) DO UPDATE
           SET name = EXCLUDED.name,
               description = EXCLUDED.description
         RETURNING id`,
        [r.code, r.name, r.description]
      );
      roleIds[r.code] = res.rows[0].id;
    }

    const permIds = {};
    for (const p of PERMISSIONS) {
      const res = await client.query(
        `INSERT INTO permissions (code, resource, action, description)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (code) DO UPDATE
           SET resource = EXCLUDED.resource,
               action = EXCLUDED.action,
               description = EXCLUDED.description
         RETURNING id`,
        [p.code, p.resource, p.action, p.description]
      );
      permIds[p.code] = res.rows[0].id;
    }

    // The seed file is the source of truth for the baseline RBAC matrix:
    // clear stale grants first so removed permissions do not linger.
    for (const [roleCode, permCodes] of Object.entries(ROLE_PERMISSION_MAP)) {
      const roleId = roleIds[roleCode];
      await client.query('DELETE FROM role_permissions WHERE role_id = $1', [roleId]);
      for (const permCode of permCodes) {
        await client.query(
          `INSERT INTO role_permissions (role_id, permission_id)
           VALUES ($1, $2)
           ON CONFLICT (role_id, permission_id) DO NOTHING`,
          [roleId, permIds[permCode]]
        );
      }
    }

    // Create or restore the initial Super Admin account.
    const adminHash = await bcrypt.hash(adminPassword, 10);
    const adminRes = await client.query(
      `INSERT INTO users (name, email, password_hash, role_id, is_active)
       VALUES ($1, $2, $3, $4, TRUE)
       ON CONFLICT (email) DO UPDATE
         SET name = EXCLUDED.name,
             password_hash = EXCLUDED.password_hash,
             role_id = EXCLUDED.role_id,
             is_active = TRUE
       RETURNING id, email`,
      [adminName, adminEmail, adminHash, roleIds.SUPER_ADMIN]
    );

    // Seed baseline Computer Studies department, academic years, programs, divisions, and demo Student/HOD accounts.
    const existingCsDept = await client.query(`SELECT id FROM departments WHERE code = 'CS' LIMIT 1`);
    const existingLegacyDept = await client.query(`SELECT id FROM departments WHERE code = 'MPICS' LIMIT 1`);
    let deptRes;
    if (existingCsDept.rowCount === 0 && existingLegacyDept.rowCount > 0) {
      deptRes = await client.query(
        `UPDATE departments
         SET code = 'CS', name = 'Department of Computer Studies'
         WHERE id = $1
         RETURNING id`,
        [existingLegacyDept.rows[0].id]
      );
    } else {
      deptRes = await client.query(
        `INSERT INTO departments (code, name)
         VALUES ('CS', 'Department of Computer Studies')
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`
      );
    }
    const deptId = deptRes.rows[0].id;

    await client.query(
      `INSERT INTO academic_years (label, starts_on, ends_on, is_active)
       VALUES ('2025-26', '2025-07-01', '2026-06-30', FALSE)
       ON CONFLICT (label) DO NOTHING`
    );
    const activeCheck = await client.query('SELECT id FROM academic_years WHERE is_active = TRUE LIMIT 1');
    const shouldActivate2627 = activeCheck.rowCount === 0;
    const activeAyRes = await client.query(
      `INSERT INTO academic_years (label, starts_on, ends_on, is_active)
       VALUES ('2026-27', '2026-07-01', '2027-06-30', $1)
       ON CONFLICT (label) DO UPDATE SET starts_on = EXCLUDED.starts_on
       RETURNING id`,
      [shouldActivate2627]
    );
    const ayId = activeAyRes.rows[0].id;

    // Ensure every academic year has its ODD/EVEN term pair, then give the
    // workspace an active term when none exists yet.
    await client.query(`
      INSERT INTO academic_terms (academic_year_id, term_type, starts_on, ends_on)
      SELECT
        ay.id,
        v.term_type,
        CASE
          WHEN ay.label ~ '^[0-9]{4}' THEN
            CASE WHEN v.term_type = 'ODD'
              THEN make_date(substr(ay.label, 1, 4)::int, 7, 1)
              ELSE make_date(substr(ay.label, 1, 4)::int + 1, 1, 1)
            END
          ELSE ay.starts_on
        END,
        CASE
          WHEN ay.label ~ '^[0-9]{4}' THEN
            CASE WHEN v.term_type = 'ODD'
              THEN make_date(substr(ay.label, 1, 4)::int, 12, 31)
              ELSE make_date(substr(ay.label, 1, 4)::int + 1, 6, 30)
            END
          ELSE ay.ends_on
        END
      FROM academic_years ay
      CROSS JOIN (VALUES ('ODD'), ('EVEN')) AS v(term_type)
      ON CONFLICT (academic_year_id, term_type) DO NOTHING
    `);

    const activeTermCheck = await client.query(
      'SELECT id FROM academic_terms WHERE is_active = TRUE LIMIT 1'
    );
    if (activeTermCheck.rowCount === 0) {
      await client.query(`
        UPDATE academic_terms t
        SET is_active = TRUE,
            updated_at = NOW()
        WHERE t.id = (
          SELECT t2.id
          FROM academic_terms t2
          JOIN academic_years ay ON ay.id = t2.academic_year_id
          WHERE ay.is_active = TRUE
            AND t2.term_type = CASE
              WHEN EXTRACT(MONTH FROM CURRENT_DATE) BETWEEN 1 AND 6 THEN 'EVEN'
              ELSE 'ODD'
            END
          ORDER BY t2.id
          LIMIT 1
        )
      `);
    }

    const sem3TermRes = await client.query(
      `SELECT id FROM academic_terms
       WHERE academic_year_id = $1 AND term_type = 'ODD'
       LIMIT 1`,
      [ayId]
    );
    const sem3TermId = sem3TermRes.rows[0]?.id || null;

    const bcaRes = await client.query(
      `INSERT INTO programs (department_id, code, name, total_semesters)
       VALUES ($1, 'BCA', 'BCA', 6)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [deptId]
    );
    const bcaId = bcaRes.rows[0].id;

    await client.query(
      `INSERT INTO programs (department_id, code, name, total_semesters)
       VALUES
         ($1, 'BCA_HONS', 'BCA (Hons)', 8),
         ($1, 'MCA', 'MCA', 4)
       ON CONFLICT (code) DO NOTHING`,
      [deptId]
    );

    const divIIIARes = await client.query(
      `INSERT INTO divisions (program_id, academic_year_id, semester, name, stream)
       VALUES ($1, $2, 3, 'III-A', 'Core')
       ON CONFLICT (program_id, semester, name) DO UPDATE SET stream = EXCLUDED.stream
       RETURNING id`,
      [bcaId, ayId]
    );
    const divIIIAId = divIIIARes.rows[0].id;

    await client.query(
      `INSERT INTO divisions (program_id, academic_year_id, semester, name, stream)
       VALUES
         ($1, $2, 1, 'I-A (GEN)', 'General'),
         ($1, $2, 1, 'I-B (AI & ML)', 'AI & ML'),
         ($1, $2, 2, 'II-A', 'Core'),
         ($1, $2, 2, 'II-B', 'Core'),
         ($1, $2, 3, 'III-B', 'Core'),
         ($1, $2, 5, 'V-A', 'Electives')
       ON CONFLICT (program_id, semester, name) DO NOTHING`,
      [bcaId, ayId]
    );

    const tgB1Res = await client.query(
      `INSERT INTO teaching_groups (division_id, code, group_type, max_students, room_code)
       VALUES ($1, 'B1', 'LAB_BATCH', 36, 'L7')
       ON CONFLICT (division_id, code) DO UPDATE SET room_code = EXCLUDED.room_code
       RETURNING id`,
      [divIIIAId]
    );
    const tgB1Id = tgB1Res.rows[0].id;

    await client.query(
      `INSERT INTO teaching_groups (division_id, code, group_type, max_students, room_code)
       VALUES ($1, 'B2', 'LAB_BATCH', 36, 'L1')
       ON CONFLICT (division_id, code) DO NOTHING`,
      [divIIIAId]
    );

    // Migrate legacy subject code U33F7BLG -> U33F7LBG if present from an earlier seed.
    const legacyLbg = await client.query(`SELECT id FROM subjects WHERE code = 'U33F7BLG' LIMIT 1`);
    const canonicalLbg = await client.query(`SELECT id FROM subjects WHERE code = 'U33F7LBG' LIMIT 1`);
    if (legacyLbg.rowCount > 0 && canonicalLbg.rowCount === 0) {
      await client.query(
        `UPDATE subjects
         SET code = 'U33F7LBG',
             name = 'Management Lessons from Bhagavad Gita',
             is_elective = FALSE
         WHERE id = $1`,
        [legacyLbg.rows[0].id]
      );
    }

    // Seed verified curriculum courses (Sem 1 2025-26 batch, Sem 2 & Sem 3 2024-25 batch).
    const masterSubjectIdByCode = new Map();
    for (const course of COURSE_MASTER) {
      const subRes = await client.query(
        `INSERT INTO subjects (
           code, name, department_id, program_id, semester, credits, is_elective,
           course_type, lecture_credits, practical_credits, lecture_hours, practical_hours,
           has_practical, ce_max, see_max, total_marks, admission_batch, source_document
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
         ON CONFLICT (program_id, admission_batch, code) DO UPDATE
           SET name = EXCLUDED.name,
               department_id = EXCLUDED.department_id,
               semester = EXCLUDED.semester,
               credits = EXCLUDED.credits,
               is_elective = EXCLUDED.is_elective,
               course_type = EXCLUDED.course_type,
               lecture_credits = EXCLUDED.lecture_credits,
               practical_credits = EXCLUDED.practical_credits,
               lecture_hours = EXCLUDED.lecture_hours,
               practical_hours = EXCLUDED.practical_hours,
               has_practical = EXCLUDED.has_practical,
               ce_max = EXCLUDED.ce_max,
               see_max = EXCLUDED.see_max,
               total_marks = EXCLUDED.total_marks,
               source_document = EXCLUDED.source_document,
               updated_at = NOW()
         RETURNING id, code`,
        [
          course.code,
          course.name,
          deptId,
          bcaId,
          course.semester,
          course.credits,
          course.isElective,
          course.courseType,
          course.lectureCredits,
          course.practicalCredits,
          course.lectureHours,
          course.practicalHours,
          Boolean(course.hasPractical),
          course.ceMax,
          course.seeMax,
          course.totalMarks,
          course.admissionBatch,
          course.sourceDocument,
        ]
      );
      masterSubjectIdByCode.set(subRes.rows[0].code, subRes.rows[0].id);
    }
    const dbmId = masterSubjectIdByCode.get('U33A3DBM');

    // Seed all 23 faculty & HOD accounts (FAC-001 to FAC-023), updating legacy SKP/NBP in place.
    const facultyUserIdByCode = new Map();
    for (const member of FACULTY_MASTER) {
      const configuredPassword =
        member.role === 'HOD' ? envHodPassword || envFacultyPassword : envFacultyPassword;
      const rawPassword = configuredPassword || generateRandomPassword();
      const passwordHash = await bcrypt.hash(rawPassword, 10);
      const roleId = roleIds[member.role || 'FACULTY'];
      const email = member.email.toLowerCase();
      const legacyEmail = member.legacyEmail ? member.legacyEmail.toLowerCase() : null;
      if (!configuredPassword) {
        generatedCredentials.push({
          shortCode: member.shortCode,
          role: member.role || 'FACULTY',
          email,
          password: rawPassword,
        });
      }

      const existingUserRes = await client.query(
        `SELECT u.id
         FROM users u
         LEFT JOIN faculty_profiles fp ON fp.user_id = u.id
         WHERE u.email = $1
            OR ($2::text IS NOT NULL AND u.email = $2)
            OR fp.short_code = $3
         ORDER BY CASE
           WHEN u.email = $1 THEN 0
           WHEN $2::text IS NOT NULL AND u.email = $2 THEN 1
           ELSE 2
         END
         LIMIT 1`,
        [email, legacyEmail, member.shortCode]
      );

      let userId;
      if (existingUserRes.rowCount > 0) {
        userId = existingUserRes.rows[0].id;
        await client.query(
          `UPDATE users
           SET name = $1,
               email = $2,
               password_hash = $3,
               role_id = $4,
               is_active = TRUE,
               updated_at = NOW()
           WHERE id = $5`,
          [member.name, email, passwordHash, roleId, userId]
        );
      } else {
        const insUserRes = await client.query(
          `INSERT INTO users (name, email, password_hash, role_id, is_active)
           VALUES ($1, $2, $3, $4, TRUE)
           RETURNING id`,
          [member.name, email, passwordHash, roleId]
        );
        userId = insUserRes.rows[0].id;
      }

      await client.query(
        `INSERT INTO faculty_profiles (user_id, short_code, department_id, designation, max_weekly_hours, phone)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (user_id) DO UPDATE
           SET short_code = EXCLUDED.short_code,
               department_id = EXCLUDED.department_id,
               designation = EXCLUDED.designation,
               max_weekly_hours = EXCLUDED.max_weekly_hours,
               phone = EXCLUDED.phone,
               updated_at = NOW()`,
        [userId, member.shortCode, deptId, member.designation, member.maxWeeklyHours, member.phone]
      );

      facultyUserIdByCode.set(member.shortCode, userId);
    }

    const hodUserId = facultyUserIdByCode.get('SKP');
    const facultyUserId = facultyUserIdByCode.get('NBP');

    await client.query(
      `UPDATE departments SET hod_user_id = $1 WHERE id = $2 AND (hod_user_id IS NULL OR hod_user_id = $1)`,
      [hodUserId, deptId]
    );

    const stuHash = await bcrypt.hash(studentPassword, 10);
    const stuRes = await client.query(
      `INSERT INTO users (name, email, password_hash, role_id, is_active)
       VALUES ('Student Name', 'student@mpics.edu.in', $1, $2, TRUE)
       ON CONFLICT (email) DO UPDATE
         SET name = EXCLUDED.name,
             password_hash = EXCLUDED.password_hash,
             role_id = EXCLUDED.role_id,
             is_active = TRUE
       RETURNING id`,
      [stuHash, roleIds.STUDENT]
    );

    const stuProfileRes = await client.query(
      `INSERT INTO student_profiles (user_id, roll_number, program_id, semester, division_id, teaching_group_id, admission_batch)
       VALUES ($1, '25032211001', $2, 3, $3, $4, '2025-26')
       ON CONFLICT (user_id) DO UPDATE
         SET roll_number = EXCLUDED.roll_number,
             program_id = EXCLUDED.program_id,
             semester = EXCLUDED.semester,
             division_id = EXCLUDED.division_id,
             teaching_group_id = EXCLUDED.teaching_group_id,
             admission_batch = EXCLUDED.admission_batch
       RETURNING id`,
      [stuRes.rows[0].id, bcaId, divIIIAId, tgB1Id]
    );
    const studentProfileId = stuProfileRes.rows[0].id;

    const existingAlloc = await client.query(
      `SELECT 1 FROM class_allocations WHERE subject_id = $1 AND division_id = $2 AND COALESCE(teaching_group_id, 0) = $3`,
      [dbmId, divIIIAId, tgB1Id]
    );
    if (existingAlloc.rowCount === 0) {
      await client.query(
        `INSERT INTO class_allocations (academic_year_id, term_id, faculty_id, subject_id, division_id, teaching_group_id, room_code, weekly_hours, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, 'L7', 4, $7)`,
        [ayId, sem3TermId, hodUserId, dbmId, divIIIAId, tgB1Id, adminRes.rows[0].id]
      );
    }

    // ---- Demo attendance for Semester 3 (2024-25 batch in AY 2026-27) ----
    const sem3SubjectsRes = await client.query(
      `SELECT id, code FROM subjects WHERE program_id = $1 AND semester = 3 AND admission_batch = '2024-25' ORDER BY code`,
      [bcaId]
    );
    const subjByCode = new Map(sem3SubjectsRes.rows.map((s) => [s.code, s.id]));

    // Ensure NBP faculty owns U33A1OOP (Div III-A theory) & U33E6SM (Div III-A B1 lab) + published timetable slots.
    const facPlans = [
      { code: 'U33A1OOP', groupId: null, room: 'L1', hours: 4, days: [1, 5], start: '09:00', end: '10:00', type: 'LECTURE' },
      { code: 'U33E6SM', groupId: tgB1Id, room: 'C2', hours: 2, days: [3, 5], start: '11:00', end: '12:00', type: 'LAB' },
    ];
    for (const fp of facPlans) {
      const sId = subjByCode.get(fp.code);
      if (!sId) continue;
      const allocCheck = await client.query(
        `SELECT id FROM class_allocations WHERE subject_id = $1 AND division_id = $2 AND COALESCE(teaching_group_id, 0) = $3`,
        [sId, divIIIAId, fp.groupId || 0]
      );
      let allocId = allocCheck.rows[0]?.id;
      if (!allocId) {
        const insAlloc = await client.query(
          `INSERT INTO class_allocations (academic_year_id, term_id, faculty_id, subject_id, division_id, teaching_group_id, room_code, weekly_hours, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id`,
          [ayId, sem3TermId, facultyUserId, sId, divIIIAId, fp.groupId, fp.room, fp.hours, adminRes.rows[0].id]
        );
        allocId = insAlloc.rows[0].id;
      }

      for (const dow of fp.days) {
        const slotCheck = await client.query(
          `SELECT 1 FROM timetable_slots WHERE department_id = $1 AND division_id = $2 AND day_of_week = $3 AND start_time = $4`,
          [deptId, divIIIAId, dow, fp.start]
        );
        if (slotCheck.rowCount === 0) {
          await client.query(
            `INSERT INTO timetable_slots
               (department_id, academic_year_id, allocation_id, program_id, semester, division_id,
                teaching_group_id, subject_id, faculty_id, day_of_week, start_time, end_time,
                room_code, slot_type, status, published_at, published_by, created_by)
             VALUES ($1, $2, $3, $4, 3, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'PUBLISHED', NOW(), $14, $14)`,
            [
              deptId, ayId, allocId, bcaId, divIIIAId, fp.groupId, sId, facultyUserId,
              dow, fp.start, fp.end, fp.room, fp.type, hodUserId,
            ]
          );
        }
      }
    }

    // Link any allocation created before the term model existed to the term
    // that matches its academic year and semester parity. Never deletes rows.
    await client.query(
      `UPDATE class_allocations ca
       SET term_id = t.id,
           updated_at = NOW()
       FROM divisions d, academic_terms t
       WHERE ca.division_id = d.id
         AND ca.term_id IS NULL
         AND t.academic_year_id = COALESCE(ca.academic_year_id, $1)
         AND t.term_type = CASE WHEN d.semester % 2 = 1 THEN 'ODD' ELSE 'EVEN' END`,
      [ayId]
    );

    const attendancePlan = {
      U33A1OOP: { days: [2, 4], rate: 0.84 },
      U33A2DFS: { days: [1, 4], rate: 0.79 },
      U33A3DBM: { days: [1, 3], rate: 0.88 },
      U33C4DMS: { days: [3, 5], rate: 0.72 },
      U33D5EES: { days: [5], rate: 0.9 },
      U33E6SM: { days: [2], rate: 0.68 },
      U33F7LBG: { days: [1], rate: 0.86 },
    };

    const termStart = new Date('2026-07-01T00:00:00');
    const termEnd = new Date('2026-12-31T00:00:00');
    const now = new Date();
    const cutoff = now < termStart ? termStart : now > termEnd ? termEnd : now;
    let attendanceSeeded = 0;

    for (const subject of sem3SubjectsRes.rows) {
      const plan = attendancePlan[subject.code] || { days: [1, 3], rate: 0.8 };
      for (let day = new Date(termStart); day <= cutoff; day.setDate(day.getDate() + 1)) {
        if (!plan.days.includes(day.getDay())) continue;

        const dayNumber = Math.floor(day.getTime() / 86400000);
        const roll = seededUnit(subject.id * 100003 + dayNumber * 31);
        const status = roll < plan.rate ? 'P' : 'A';
        const dateStr = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(
          day.getDate()
        ).padStart(2, '0')}`;

        const inserted = await client.query(
          `INSERT INTO attendance_records (student_profile_id, subject_id, attendance_date, status, marked_by)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (student_profile_id, subject_id, attendance_date) DO UPDATE
             SET status = EXCLUDED.status,
                 marked_by = EXCLUDED.marked_by`,
          [studentProfileId, subject.id, dateStr, status, hodUserId]
        );
        attendanceSeeded += inserted.rowCount;
      }
    }

    // ---- Demo semester results (Semesters 1-3) ----
    const ay2526Res = await client.query(
      `SELECT id FROM academic_years WHERE label = '2025-26' LIMIT 1`
    );
    const ay2526Id = ay2526Res.rows[0]?.id || null;
    const subjectIdByCode = new Map(sem3SubjectsRes.rows.map((subject) => [subject.code, subject.id]));

    const resultPlans = [
      {
        academicYearId: ay2526Id,
        semester: 1,
        session: 'Nov - Dec 2025',
        declaredOn: '2025-12-20',
        courses: [
          ['U32A1PFS', 'Programming Fundamentals', 4, 8, 'A'],
          ['U32A2MTH', 'Mathematics I', 4, 7, 'B+'],
          ['U32A3DEL', 'Digital Electronics', 4, 8, 'A'],
          ['U32A4COM', 'Communication Skills', 3, 9, 'A+'],
          ['U32A5ENV', 'Environmental Studies', 2, 8, 'A'],
        ],
      },
      {
        academicYearId: ay2526Id,
        semester: 2,
        session: 'Apr - May 2026',
        declaredOn: '2026-05-20',
        courses: [
          ['U32B1DSA', 'Data Structures', 4, 9, 'A+'],
          ['U32B2MTH', 'Mathematics II', 4, 8, 'A'],
          ['U32B3COA', 'Computer Organization', 4, 8, 'A'],
          ['U32B4WEB', 'Web Technology', 4, 9, 'A+'],
          ['U32B5PES', 'Professional Ethics', 2, 9, 'A+'],
        ],
      },
      {
        academicYearId: ayId,
        semester: 3,
        session: 'Nov - Dec 2026',
        declaredOn: '2026-12-05',
        courses: [
          ['U33A1OOP', 'Object Oriented Concepts and Programming', 4, 9, 'A+'],
          ['U33A2DFS', 'Data and File Structure', 4, 8, 'A'],
          ['U33A3DBM', 'Database Management System', 4, 9, 'A+'],
          ['U33C4DMS', 'Discrete Mathematics and Statistical Computation', 4, 9, 'A+'],
          ['U33D5EES', 'Employability Enhancement Skills', 2, 8, 'A'],
          ['U33E6SM', 'System Maintenance', 2, 7, 'B+'],
          ['U33F7LBG', 'Management Lessons from Bhagavad Gita', 2, 9, 'A+'],
        ],
      },
    ];

    for (const plan of resultPlans) {
      if (!plan.academicYearId) continue;

      const resultRes = await client.query(
        `INSERT INTO exam_results
           (student_profile_id, academic_year_id, semester, session_label, status, declared_on, extra_credits)
         VALUES ($1, $2, $3, $4, 'PASS', $5, 0)
         ON CONFLICT (student_profile_id, academic_year_id, semester, session_label) DO UPDATE
           SET status = EXCLUDED.status,
               declared_on = EXCLUDED.declared_on,
               extra_credits = EXCLUDED.extra_credits,
               updated_at = NOW()
         RETURNING id`,
        [studentProfileId, plan.academicYearId, plan.semester, plan.session, plan.declaredOn]
      );
      const examResultId = resultRes.rows[0].id;

      await client.query('DELETE FROM exam_result_courses WHERE exam_result_id = $1', [examResultId]);

      for (const [code, title, credits, gradePoint, grade] of plan.courses) {
        await client.query(
          `INSERT INTO exam_result_courses
             (exam_result_id, subject_id, course_code, course_title, grade_point, grade, credits, credit_points)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            examResultId,
            subjectIdByCode.get(code) || null,
            code,
            title,
            gradePoint,
            grade,
            credits,
            gradePoint * credits,
          ]
        );
      }
    }

    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, details)
       VALUES ($1, 'SUPER_ADMIN', 'SEED_COMPLETED', 'system', 'initial', $2::jsonb)`,
      [
        adminRes.rows[0].id,
        JSON.stringify({
          roles: ROLES.length,
          permissions: PERMISSIONS.length,
          department: 'CS',
          courses: COURSE_MASTER.length,
          faculty: FACULTY_MASTER.length,
          attendance_records: attendanceSeeded,
          exam_results: resultPlans.length,
        }),
      ]
    );

    return { adminEmail: adminRes.rows[0].email, generatedCredentials };
  });

  console.log('[seed] Completed cleanly.');
  console.log(`[seed] Super Admin: ${result.adminEmail}`);
  if (result.generatedCredentials.length > 0) {
    console.log('[seed] Generated one-time passwords (save now; not stored on disk):');
    for (const cred of result.generatedCredentials) {
      console.log(`  - ${cred.role} | ${cred.shortCode} | ${cred.email} | ${cred.password}`);
    }
  }
}

seed()
  .catch((err) => {
    console.error('[seed] Failed:', err.message);
    process.exit(1);
  })
  .finally(() => pool.end());
