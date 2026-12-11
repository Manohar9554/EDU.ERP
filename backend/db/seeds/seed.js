require('dotenv').config();

const bcrypt = require('bcryptjs');
const { withTransaction, pool, checkConnection } = require('../../config/db');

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
];

// SUPER_ADMIN intentionally has NO attendance:mark, scores:manage, or scores:verify.
const ROLE_PERMISSION_MAP = {
  SUPER_ADMIN: [
    'admin:overview:read',
    'rbac:read',
    'rbac:manage',
    'department:read', 'department:create', 'department:update', 'department:delete',
    'academic_year:read', 'academic_year:create', 'academic_year:update', 'academic_year:delete',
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
    'division:read', 'division:update',
    'subject:read', 'subject:create', 'subject:update',
    'user:read',
    'allocation:read', 'allocation:create', 'allocation:update', 'allocation:delete',
    'analytics:hod:read',
    'scores:verify',
    'notice:create', 'notice:read',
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

async function seed() {
  if (process.env.NODE_ENV === 'production' && process.env.SEED_ALLOW_PRODUCTION !== 'true') {
    throw new Error(
      'Refusing to run the development seed in production. Set SEED_ALLOW_PRODUCTION=true only if you understand that demo accounts and passwords will be reset.'
    );
  }

  await checkConnection();

  const adminName = process.env.SEED_ADMIN_NAME || 'System Super Admin';
  const adminEmail = (process.env.SEED_ADMIN_EMAIL || 'admin@mpics.edu.in').toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || 'Admin@123';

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

    // Seed baseline AMPICS department, academic years, programs, divisions, and demo Student/HOD accounts.
    const deptRes = await client.query(
      `INSERT INTO departments (code, name)
       VALUES ('MPICS', 'Acharya Motibhai Patel Institute of Computer Studies (AMPICS)')
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`
    );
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

    const dbmRes = await client.query(
      `INSERT INTO subjects (code, name, department_id, program_id, semester, credits, is_elective)
       VALUES ('U33A3DBM', 'Database Management System', $1, $2, 3, 4, FALSE)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [deptId, bcaId]
    );
    const dbmId = dbmRes.rows[0].id;

    await client.query(
      `INSERT INTO subjects (code, name, department_id, program_id, semester, credits, is_elective)
       VALUES
         ('U33A1OOP', 'Object Oriented Concepts and Programming', $1, $2, 3, 4, FALSE),
         ('U33A2DFS', 'Data and File Structure', $1, $2, 3, 4, FALSE),
         ('U33C4DMS', 'Discrete Mathematics and Statistical Computation', $1, $2, 3, 4, FALSE)
       ON CONFLICT (code) DO NOTHING`,
      [deptId, bcaId]
    );

    // Seed HOD (Savan K Patel - SKP) and demo Student account for RBAC verification.
    const hodHash = await bcrypt.hash('Hod@1234', 10);
    const hodRes = await client.query(
      `INSERT INTO users (name, email, password_hash, role_id, is_active)
       VALUES ('Savan K Patel', 'skp@mpics.edu.in', $1, $2, TRUE)
       ON CONFLICT (email) DO UPDATE
         SET name = EXCLUDED.name,
             password_hash = EXCLUDED.password_hash,
             role_id = EXCLUDED.role_id,
             is_active = TRUE
       RETURNING id`,
      [hodHash, roleIds.HOD]
    );
    const hodUserId = hodRes.rows[0].id;

    await client.query(
      `UPDATE departments SET hod_user_id = $1 WHERE id = $2 AND hod_user_id IS NULL`,
      [hodUserId, deptId]
    );

    await client.query(
      `INSERT INTO faculty_profiles (user_id, short_code, department_id, designation, max_weekly_hours)
       VALUES ($1, 'SKP', $2, 'Professor & HOD', 18)
       ON CONFLICT (user_id) DO NOTHING`,
      [hodUserId, deptId]
    );

    const stuHash = await bcrypt.hash('Student@123', 10);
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

    await client.query(
      `INSERT INTO student_profiles (user_id, roll_number, program_id, semester, division_id, teaching_group_id)
       VALUES ($1, '25032211001', $2, 3, $3, $4)
       ON CONFLICT (user_id) DO NOTHING`,
      [stuRes.rows[0].id, bcaId, divIIIAId, tgB1Id]
    );

    const existingAlloc = await client.query(
      `SELECT 1 FROM class_allocations WHERE subject_id = $1 AND division_id = $2 AND COALESCE(teaching_group_id, 0) = $3`,
      [dbmId, divIIIAId, tgB1Id]
    );
    if (existingAlloc.rowCount === 0) {
      await client.query(
        `INSERT INTO class_allocations (academic_year_id, faculty_id, subject_id, division_id, teaching_group_id, room_code, weekly_hours, created_by)
         VALUES ($1, $2, $3, $4, $5, 'L7', 4, $6)`,
        [ayId, hodUserId, dbmId, divIIIAId, tgB1Id, adminRes.rows[0].id]
      );
    }

    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, details)
       VALUES ($1, 'SUPER_ADMIN', 'SEED_COMPLETED', 'system', 'initial', $2::jsonb)`,
      [
        adminRes.rows[0].id,
        JSON.stringify({ roles: ROLES.length, permissions: PERMISSIONS.length, department: 'MPICS' }),
      ]
    );

    return { adminEmail: adminRes.rows[0].email };
  });

  console.log('[seed] Completed cleanly.');
  console.log(`[seed] Super Admin: ${result.adminEmail}`);
}

seed()
  .catch((err) => {
    console.error('[seed] Failed:', err.message);
    process.exit(1);
  })
  .finally(() => pool.end());
