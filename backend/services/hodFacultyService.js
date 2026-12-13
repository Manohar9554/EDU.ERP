const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { recordAudit } = require('../utils/audit');
const academicTermService = require('./academicTermService');
const { getEffectiveWorkloadRule } = require('./workloadSettingsService');

function formatFacultyRow(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    isActive: row.is_active,
    shortCode: row.short_code,
    designation: row.designation,
    maxWeeklyHours: row.max_weekly_hours,
    phone: row.phone,
    allocatedHours: Number(row.allocated_hours || 0),
    allocationCount: Number(row.allocation_count || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at,
  };
}

async function resolveDepartmentId(userId) {
  const res = await db.query(
    `SELECT DISTINCT d.id
     FROM departments d
     LEFT JOIN faculty_profiles fp ON fp.department_id = d.id
     WHERE d.hod_user_id = $1 OR fp.user_id = $1
     ORDER BY d.id
     LIMIT 1`,
    [userId]
  );
  return res.rows[0]?.id || null;
}

async function listFaculty(actorUserId, query = '') {
  const deptId = await resolveDepartmentId(actorUserId);
  if (!deptId) return { faculty: [], activeTerm: null, workloadRule: null };

  const [activeTerm, workloadRule] = await Promise.all([
    academicTermService.getActiveTerm(db),
    getEffectiveWorkloadRule(db, deptId),
  ]);
  const activeTermId = activeTerm?.id || null;

  const params = [deptId, activeTermId];
  const conditions = [
    'fp.department_id = $1',
    `r.code IN ('FACULTY', 'HOD')`,
  ];

  if (query.trim()) {
    params.push(`%${query.trim().toLowerCase()}%`);
    const idx = params.length;
    conditions.push(`(
      LOWER(u.name) LIKE $${idx}
      OR LOWER(u.email) LIKE $${idx}
      OR LOWER(fp.short_code) LIKE $${idx}
      OR LOWER(COALESCE(fp.designation, '')) LIKE $${idx}
    )`);
  }

  const res = await db.query(
    `SELECT
       u.id, u.name, u.email, u.is_active, u.created_at, u.updated_at, u.last_login_at,
       fp.short_code, fp.designation,
       COALESCE(fp.max_weekly_hours, ${Number(workloadRule.defaultMaxWeeklyHours)}) AS max_weekly_hours,
       fp.phone,
       COALESCE(allocation_totals.allocated_hours, 0)::int AS allocated_hours,
       COALESCE(allocation_totals.allocation_count, 0)::int AS allocation_count
     FROM users u
     JOIN roles r ON r.id = u.role_id
     JOIN faculty_profiles fp ON fp.user_id = u.id
     LEFT JOIN LATERAL (
       SELECT SUM(ca.weekly_hours) AS allocated_hours, COUNT(*) AS allocation_count
       FROM class_allocations ca
       WHERE ca.faculty_id = u.id
         AND ca.is_active = TRUE
         AND ($2::int IS NULL OR ca.term_id = $2)
     ) allocation_totals ON TRUE
     WHERE ${conditions.join(' AND ')}
     ORDER BY u.name ASC`,
    params
  );

  return {
    faculty: res.rows.map(formatFacultyRow),
    activeTerm,
    workloadRule,
  };
}

async function getFacultyById(client, facultyId, deptId, activeTermId = null) {
  let termId = activeTermId;
  if (termId === null) {
    const activeTerm = await academicTermService.getActiveTerm(client);
    termId = activeTerm?.id || null;
  }

  const res = await client.query(
    `SELECT
       u.id, u.name, u.email, u.is_active, u.created_at, u.updated_at, u.last_login_at,
       fp.short_code, fp.designation, fp.max_weekly_hours, fp.phone,
       COALESCE(allocation_totals.allocated_hours, 0)::int AS allocated_hours,
       COALESCE(allocation_totals.allocation_count, 0)::int AS allocation_count
     FROM users u
     JOIN roles r ON r.id = u.role_id
     JOIN faculty_profiles fp ON fp.user_id = u.id
     LEFT JOIN LATERAL (
       SELECT SUM(ca.weekly_hours) AS allocated_hours, COUNT(*) AS allocation_count
       FROM class_allocations ca
       WHERE ca.faculty_id = u.id
         AND ca.is_active = TRUE
         AND ($3::int IS NULL OR ca.term_id = $3)
     ) allocation_totals ON TRUE
     WHERE u.id = $1 AND fp.department_id = $2 AND r.code IN ('FACULTY', 'HOD')
     LIMIT 1`,
    [facultyId, deptId, termId]
  );
  return res.rows[0] || null;
}

async function createFaculty(data, actor) {
  const deptId = await resolveDepartmentId(actor.id);
  if (!deptId) {
    throw new AppError(400, 'VALIDATION_ERROR', 'No department is assigned to this HOD account.');
  }

  return db.withTransaction(async (client) => {
    const roleRes = await client.query(`SELECT id FROM roles WHERE code = 'FACULTY'`);
    const role = roleRes.rows[0];
    if (!role) throw new AppError(500, 'CONFIG_ERROR', 'FACULTY role is not configured.');

    const passwordHash = await bcrypt.hash(data.password, 10);
    const userRes = await client.query(
      `INSERT INTO users (name, email, password_hash, role_id, is_active)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [data.name, data.email, passwordHash, role.id, data.isActive !== false]
    );
    const userId = userRes.rows[0].id;

    const workloadRule = await getEffectiveWorkloadRule(client, deptId);
    const maxWeeklyHours =
      data.maxWeeklyHours !== undefined && data.maxWeeklyHours !== null
        ? Number(data.maxWeeklyHours)
        : workloadRule.defaultMaxWeeklyHours;

    await client.query(
      `INSERT INTO faculty_profiles
         (user_id, short_code, department_id, designation, max_weekly_hours, phone)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        userId,
        data.shortCode,
        deptId,
        data.designation || 'Assistant Professor',
        maxWeeklyHours,
        data.phone || null,
      ]
    );

    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'FACULTY_CREATED',
      entityType: 'users',
      entityId: userId,
      details: {
        departmentId: deptId,
        email: data.email,
        shortCode: data.shortCode,
        role: 'FACULTY',
      },
      ipAddress: actor.ipAddress,
    });

    const created = await getFacultyById(client, userId, deptId);
    return { faculty: formatFacultyRow(created) };
  });
}

async function updateFaculty(facultyId, data, actor) {
  const deptId = await resolveDepartmentId(actor.id);
  if (!deptId) {
    throw new AppError(400, 'VALIDATION_ERROR', 'No department is assigned to this HOD account.');
  }

  return db.withTransaction(async (client) => {
    const target = await getFacultyById(client, facultyId, deptId);
    if (!target) throw new AppError(404, 'NOT_FOUND', 'Faculty member not found in your department.');

    // HOD cannot change roles; only FACULTY/HOD records inside their department are editable.
    await client.query(
      `UPDATE users
       SET name = COALESCE($1, name),
           email = COALESCE($2, email),
           is_active = COALESCE($3, is_active),
           updated_at = NOW()
       WHERE id = $4`,
      [data.name || null, data.email || null, typeof data.isActive === 'boolean' ? data.isActive : null, facultyId]
    );

    if (data.password) {
      const passwordHash = await bcrypt.hash(data.password, 10);
      await client.query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [
        passwordHash,
        facultyId,
      ]);
    }

    const profileUpdates = [];
    const profileParams = [];
    const setProfile = (column, value) => {
      profileParams.push(value);
      profileUpdates.push(`${column} = $${profileParams.length}`);
    };

    if (data.shortCode !== undefined) setProfile('short_code', data.shortCode);
    if (data.designation !== undefined) setProfile('designation', data.designation);
    if (data.maxWeeklyHours !== undefined) setProfile('max_weekly_hours', data.maxWeeklyHours);
    if (data.phone !== undefined) setProfile('phone', data.phone);
    profileUpdates.push('updated_at = NOW()');

    if (profileParams.length > 0) {
      profileParams.push(facultyId);
      await client.query(
        `UPDATE faculty_profiles
         SET ${profileUpdates.join(', ')}
         WHERE user_id = $${profileParams.length}`,
        profileParams
      );
    }

    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'FACULTY_UPDATED',
      entityType: 'users',
      entityId: facultyId,
      details: {
        departmentId: deptId,
        fields: Object.keys(data).filter((key) => key !== 'password'),
        passwordReset: Boolean(data.password),
      },
      ipAddress: actor.ipAddress,
    });

    const updated = await getFacultyById(client, facultyId, deptId);
    return { faculty: formatFacultyRow(updated) };
  });
}

module.exports = {
  createFaculty,
  formatFacultyRow,
  listFaculty,
  resolveDepartmentId,
  updateFaculty,
};
