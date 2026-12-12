const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { recordAudit } = require('../utils/audit');
const { matchesBatch, normalizeBatch, sqlParamBatchMatches } = require('../utils/batchScope');
const academicTermService = require('./academicTermService');
const { resolveProfileCode } = require('./assessmentProfileService');

const VALID_COURSE_TYPES = new Set(['MAJOR', 'MINOR', 'IDC', 'AEC', 'IKS', 'SEC', 'VAC']);
const SUBJECT_PROFILE_PRESETS = {
  'theory-50': {
    profileCode: 'theory-50',
    hasPractical: false,
    ceMax: 25,
    seeMax: 25,
    totalMarks: 50,
    defaultLectureCredits: 2,
    defaultPracticalCredits: 0,
    defaultLectureHours: 2,
    defaultPracticalHours: 0,
  },
  'theory-100': {
    profileCode: 'theory-100',
    hasPractical: false,
    ceMax: 50,
    seeMax: 50,
    totalMarks: 100,
    defaultLectureCredits: 4,
    defaultPracticalCredits: 0,
    defaultLectureHours: 4,
    defaultPracticalHours: 0,
  },
  practical: {
    profileCode: 'practical',
    hasPractical: true,
    ceMax: 50,
    seeMax: 50,
    totalMarks: 100,
    defaultLectureCredits: 2,
    defaultPracticalCredits: 2,
    defaultLectureHours: 2,
    defaultPracticalHours: 4,
  },
};

function safeResolveProfileCode(row) {
  try {
    return resolveProfileCode(row);
  } catch {
    return null;
  }
}

function normalizeSubjectScheme(data = {}) {
  const courseType = String(data.courseType || 'MAJOR').trim().toUpperCase();
  if (!VALID_COURSE_TYPES.has(courseType)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `courseType must be one of: ${Array.from(VALID_COURSE_TYPES).join(', ')}.`,
      { field: 'courseType' }
    );
  }

  const rawPattern = data.examPattern ?? data.profileCode ?? null;
  const requestedPattern = rawPattern ? String(rawPattern).trim().toLowerCase() : null;
  if (requestedPattern && requestedPattern !== 'auto' && !SUBJECT_PROFILE_PRESETS[requestedPattern]) {
    throw new AppError(
      400,
      'INVALID_SUBJECT_SCHEME',
      `examPattern must be theory-50, theory-100, practical, or auto (got "${rawPattern}").`,
      { field: 'examPattern' }
    );
  }

  const explicitHasPractical = data.hasPractical === undefined || data.hasPractical === null ? null : Boolean(data.hasPractical);
  const explicitLectCr = data.lectureCredits ?? null;
  const explicitPracCr = data.practicalCredits ?? null;
  const explicitCredits = data.credits ?? null;

  let presetKey = requestedPattern && requestedPattern !== 'auto' ? requestedPattern : null;
  if (!presetKey) {
    if (data.ceMax != null && data.totalMarks != null) {
      presetKey = resolveProfileCode({
        hasPractical: explicitHasPractical ?? (Number(explicitPracCr || 0) > 0),
        ceMax: data.ceMax,
        totalMarks: data.totalMarks,
      });
    } else if (explicitHasPractical === true || Number(explicitPracCr || 0) > 0) {
      presetKey = 'practical';
    } else {
      const derivedLect = explicitLectCr ?? explicitCredits ?? 4;
      if (Number(derivedLect) === 2) {
        presetKey = 'theory-50';
      } else if (Number(derivedLect) === 4) {
        presetKey = 'theory-100';
      } else {
        throw new AppError(
          400,
          'INVALID_SUBJECT_SCHEME',
          `Cannot auto-derive exam pattern from L${derivedLect}+P${explicitPracCr || 0}. Choose theory-50, theory-100, or practical explicitly.`,
          { field: 'examPattern' }
        );
      }
    }
  }

  const preset = SUBJECT_PROFILE_PRESETS[presetKey];
  const hasPractical = explicitHasPractical !== null ? explicitHasPractical : preset.hasPractical;
  const ceMax = data.ceMax ?? preset.ceMax;
  const seeMax = data.seeMax ?? preset.seeMax;
  const totalMarks = data.totalMarks ?? preset.totalMarks;

  if (ceMax + seeMax !== totalMarks) {
    throw new AppError(
      400,
      'INVALID_SUBJECT_SCHEME',
      `ceMax (${ceMax}) + seeMax (${seeMax}) must equal totalMarks (${totalMarks}).`
    );
  }

  const practicalCredits =
    explicitPracCr !== null ? Number(explicitPracCr) : preset.defaultPracticalCredits;
  let lectureCredits;
  if (explicitLectCr !== null) {
    lectureCredits = Number(explicitLectCr);
  } else if (explicitCredits !== null && (!requestedPattern || requestedPattern === 'auto')) {
    lectureCredits = Number(explicitCredits) - practicalCredits;
  } else {
    lectureCredits = preset.defaultLectureCredits;
  }

  if (!Number.isInteger(lectureCredits) || lectureCredits < 0 || lectureCredits > 12) {
    throw new AppError(400, 'VALIDATION_ERROR', 'lectureCredits must be an integer between 0 and 12.', {
      field: 'lectureCredits',
    });
  }
  if (!Number.isInteger(practicalCredits) || practicalCredits < 0 || practicalCredits > 12) {
    throw new AppError(400, 'VALIDATION_ERROR', 'practicalCredits must be an integer between 0 and 12.', {
      field: 'practicalCredits',
    });
  }

  const credits = lectureCredits + practicalCredits;
  if (credits > 12) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Total credits (lecture + practical) cannot exceed 12.', {
      field: 'credits',
    });
  }
  if (
    explicitCredits !== null &&
    explicitLectCr !== null &&
    Number(explicitCredits) !== credits
  ) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `credits (${explicitCredits}) must equal lectureCredits + practicalCredits (${credits}).`,
      { field: 'credits' }
    );
  }

  if (practicalCredits > 0 && !hasPractical) {
    throw new AppError(
      400,
      'INVALID_SUBJECT_SCHEME',
      'Subjects with practical credits must use the Practical (CE 50 / SEE 50) pattern.'
    );
  }
  if (hasPractical && practicalCredits === 0) {
    throw new AppError(
      400,
      'INVALID_SUBJECT_SCHEME',
      'Practical subjects must include at least 1 practical credit.'
    );
  }

  const resolvedCode = resolveProfileCode({ hasPractical, ceMax, totalMarks });
  if (requestedPattern && requestedPattern !== 'auto' && resolvedCode !== requestedPattern) {
    throw new AppError(
      400,
      'INVALID_SUBJECT_SCHEME',
      `Marks/practical settings resolve to "${resolvedCode}", which does not match requested pattern "${requestedPattern}".`
    );
  }

  const lectureHours =
    data.lectureHours !== undefined && data.lectureHours !== null
      ? Number(data.lectureHours)
      : lectureCredits === preset.defaultLectureCredits
        ? preset.defaultLectureHours
        : lectureCredits;
  const practicalHours =
    data.practicalHours !== undefined && data.practicalHours !== null
      ? Number(data.practicalHours)
      : practicalCredits === preset.defaultPracticalCredits
        ? preset.defaultPracticalHours
        : practicalCredits * 2;

  if (!Number.isInteger(lectureHours) || lectureHours < 0 || lectureHours > 24) {
    throw new AppError(400, 'VALIDATION_ERROR', 'lectureHours must be an integer between 0 and 24.', {
      field: 'lectureHours',
    });
  }
  if (!Number.isInteger(practicalHours) || practicalHours < 0 || practicalHours > 24) {
    throw new AppError(400, 'VALIDATION_ERROR', 'practicalHours must be an integer between 0 and 24.', {
      field: 'practicalHours',
    });
  }

  return {
    courseType,
    credits,
    lectureCredits,
    practicalCredits,
    lectureHours,
    practicalHours,
    hasPractical,
    ceMax,
    seeMax,
    totalMarks,
    profileCode: resolvedCode,
    admissionBatch: normalizeBatch(data.admissionBatch),
    sourceDocument: data.sourceDocument ? String(data.sourceDocument).trim() : null,
  };
}

const FORBIDDEN_SUPER_ADMIN_PERMS = new Set([
  'attendance:mark',
  'scores:manage',
  'scores:verify',
]);

async function getOverview() {
  const [countsRes, ayRes, auditRes, activeTerm, terms] = await Promise.all([
    db.query(`
      SELECT
        (SELECT COUNT(*)::int FROM departments) AS departments,
        (SELECT COUNT(*)::int FROM academic_years) AS academic_years,
        (SELECT COUNT(*)::int FROM programs) AS programs,
        (SELECT COUNT(*)::int FROM divisions) AS divisions,
        (SELECT COUNT(*)::int FROM teaching_groups) AS teaching_groups,
        (SELECT COUNT(*)::int FROM subjects) AS subjects,
        (SELECT COUNT(*)::int FROM users WHERE is_active = TRUE) AS active_users,
        (SELECT COUNT(*)::int FROM users u JOIN roles r ON r.id = u.role_id WHERE r.code IN ('FACULTY', 'HOD')) AS faculty_count,
        (SELECT COUNT(*)::int FROM users u JOIN roles r ON r.id = u.role_id WHERE r.code = 'STUDENT') AS student_count,
        (SELECT COUNT(*)::int FROM class_allocations) AS allocations
    `),
    db.query(`SELECT id, label, starts_on, ends_on, is_active FROM academic_years WHERE is_active = TRUE LIMIT 1`),
    db.query(`
      SELECT a.id, a.action, a.entity_type, a.entity_id, a.actor_role, a.details, a.created_at,
             u.name AS actor_name, u.email AS actor_email
      FROM audit_logs a
      LEFT JOIN users u ON u.id = a.actor_user_id
      ORDER BY a.created_at DESC
      LIMIT 12
    `),
    academicTermService.getActiveTerm(db),
    academicTermService.listTerms(db),
  ]);

  return {
    counts: countsRes.rows[0],
    activeAcademicYear: ayRes.rows[0] || null,
    activeTerm: activeTerm || null,
    terms: terms || [],
    recentAuditLogs: auditRes.rows,
  };
}

/* ---------- Academic terms ---------- */
async function listAcademicTerms() {
  return academicTermService.listTerms(db);
}

async function activateAcademicTerm(termId, actor) {
  return academicTermService.activateTerm(termId, actor);
}

/* ---------- RBAC ---------- */
async function listRoles() {
  const res = await db.query(`
    SELECT
      r.id,
      r.code,
      r.name,
      r.description,
      COUNT(DISTINCT u.id)::int AS user_count,
      COALESCE(
        ARRAY_AGG(DISTINCT p.code) FILTER (WHERE p.code IS NOT NULL),
        ARRAY[]::VARCHAR[]
      ) AS permissions
    FROM roles r
    LEFT JOIN users u ON u.role_id = r.id
    LEFT JOIN role_permissions rp ON rp.role_id = r.id
    LEFT JOIN permissions p ON p.id = rp.permission_id
    GROUP BY r.id
    ORDER BY r.id ASC
  `);
  return res.rows;
}

async function listPermissions() {
  const res = await db.query(
    `SELECT id, code, resource, action, description
     FROM permissions
     ORDER BY resource ASC, code ASC`
  );
  return res.rows;
}

async function updateRolePermissions(roleId, permissionCodes, actor) {
  return db.withTransaction(async (client) => {
    const roleRes = await client.query('SELECT id, code, name FROM roles WHERE id = $1', [roleId]);
    const role = roleRes.rows[0];
    if (!role) throw new AppError(404, 'ROLE_NOT_FOUND', 'Role not found.');

    if (role.code === 'SUPER_ADMIN') {
      const blocked = permissionCodes.filter((c) => FORBIDDEN_SUPER_ADMIN_PERMS.has(c));
      if (blocked.length > 0) {
        throw new AppError(
          400,
          'POLICY_VIOLATION',
          `Super Admin cannot be granted academic execution permissions (${blocked.join(', ')}).`
        );
      }
    } else if (permissionCodes.includes('term:manage')) {
      throw new AppError(
        400,
        'POLICY_VIOLATION',
        'term:manage is reserved for the Super Admin role.'
      );
    }

    const permRes = await client.query(
      'SELECT id, code FROM permissions WHERE code = ANY($1::varchar[])',
      [permissionCodes]
    );
    if (permRes.rowCount !== new Set(permissionCodes).size) {
      throw new AppError(400, 'VALIDATION_ERROR', 'One or more permission codes are invalid.');
    }

    await client.query('DELETE FROM role_permissions WHERE role_id = $1', [roleId]);
    for (const p of permRes.rows) {
      await client.query(
        'INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2)',
        [roleId, p.id]
      );
    }

    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'ROLE_PERMISSIONS_UPDATED',
      entityType: 'roles',
      entityId: roleId,
      details: { roleCode: role.code, permissions: permissionCodes },
      ipAddress: actor.ipAddress,
    });

    return { id: role.id, code: role.code, name: role.name, permissions: permissionCodes };
  });
}

/* ---------- Departments ---------- */
async function listDepartments() {
  const res = await db.query(`
    SELECT d.id, d.code, d.name, d.hod_user_id, u.name AS hod_name, u.email AS hod_email, d.created_at
    FROM departments d
    LEFT JOIN users u ON u.id = d.hod_user_id
    ORDER BY d.code ASC
  `);
  return res.rows;
}

async function createDepartment(data, actor) {
  return db.withTransaction(async (client) => {
    const res = await client.query(
      `INSERT INTO departments (code, name, hod_user_id)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [data.code, data.name, data.hodUserId || null]
    );
    const created = res.rows[0];
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'DEPARTMENT_CREATED',
      entityType: 'departments',
      entityId: created.id,
      details: { code: created.code, name: created.name },
      ipAddress: actor.ipAddress,
    });
    return created;
  });
}

async function updateDepartment(id, data, actor) {
  return db.withTransaction(async (client) => {
    const res = await client.query(
      `UPDATE departments
       SET code = $1, name = $2, hod_user_id = $3, updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [data.code, data.name, data.hodUserId || null, id]
    );
    if (res.rowCount === 0) throw new AppError(404, 'NOT_FOUND', 'Department not found.');
    const updated = res.rows[0];
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'DEPARTMENT_UPDATED',
      entityType: 'departments',
      entityId: id,
      details: { code: updated.code, name: updated.name, hodUserId: updated.hod_user_id },
      ipAddress: actor.ipAddress,
    });
    return updated;
  });
}

async function deleteDepartment(id, actor) {
  return db.withTransaction(async (client) => {
    const res = await client.query('DELETE FROM departments WHERE id = $1 RETURNING id, code', [id]);
    if (res.rowCount === 0) throw new AppError(404, 'NOT_FOUND', 'Department not found.');
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'DEPARTMENT_DELETED',
      entityType: 'departments',
      entityId: id,
      details: { code: res.rows[0].code },
      ipAddress: actor.ipAddress,
    });
    return { deleted: true, id };
  });
}

/* ---------- Academic Years ---------- */
async function listAcademicYears() {
  const res = await db.query(
    'SELECT id, label, starts_on, ends_on, is_active, created_at FROM academic_years ORDER BY label DESC'
  );
  return res.rows;
}

async function createAcademicYear(data, actor) {
  return db.withTransaction(async (client) => {
    if (data.isActive) {
      await client.query('UPDATE academic_years SET is_active = FALSE WHERE is_active = TRUE');
    }
    const res = await client.query(
      `INSERT INTO academic_years (label, starts_on, ends_on, is_active)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [data.label, data.startsOn || null, data.endsOn || null, Boolean(data.isActive)]
    );
    const created = res.rows[0];
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'ACADEMIC_YEAR_CREATED',
      entityType: 'academic_years',
      entityId: created.id,
      details: { label: created.label, isActive: created.is_active },
      ipAddress: actor.ipAddress,
    });
    return created;
  });
}

async function updateAcademicYear(id, data, actor) {
  return db.withTransaction(async (client) => {
    if (data.isActive) {
      await client.query('UPDATE academic_years SET is_active = FALSE WHERE is_active = TRUE AND id <> $1', [id]);
    }
    const res = await client.query(
      `UPDATE academic_years
       SET label = $1, starts_on = $2, ends_on = $3, is_active = $4, updated_at = NOW()
       WHERE id = $5
       RETURNING *`,
      [data.label, data.startsOn || null, data.endsOn || null, Boolean(data.isActive), id]
    );
    if (res.rowCount === 0) throw new AppError(404, 'NOT_FOUND', 'Academic year not found.');
    const updated = res.rows[0];
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'ACADEMIC_YEAR_UPDATED',
      entityType: 'academic_years',
      entityId: id,
      details: { label: updated.label, isActive: updated.is_active },
      ipAddress: actor.ipAddress,
    });
    return updated;
  });
}

async function deleteAcademicYear(id, actor) {
  return db.withTransaction(async (client) => {
    const res = await client.query('DELETE FROM academic_years WHERE id = $1 RETURNING id, label', [id]);
    if (res.rowCount === 0) throw new AppError(404, 'NOT_FOUND', 'Academic year not found.');
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'ACADEMIC_YEAR_DELETED',
      entityType: 'academic_years',
      entityId: id,
      details: { label: res.rows[0].label },
      ipAddress: actor.ipAddress,
    });
    return { deleted: true, id };
  });
}

/* ---------- Programs ---------- */
async function listPrograms() {
  const res = await db.query(`
    SELECT p.id, p.code, p.name, p.total_semesters, p.department_id,
           d.code AS department_code, d.name AS department_name
    FROM programs p
    JOIN departments d ON d.id = p.department_id
    ORDER BY p.name ASC
  `);
  return res.rows;
}

async function createProgram(data, actor) {
  return db.withTransaction(async (client) => {
    const res = await client.query(
      `INSERT INTO programs (department_id, code, name, total_semesters)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [data.departmentId, data.code, data.name, data.totalSemesters]
    );
    const created = res.rows[0];
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'PROGRAM_CREATED',
      entityType: 'programs',
      entityId: created.id,
      details: { code: created.code, name: created.name, totalSemesters: created.total_semesters },
      ipAddress: actor.ipAddress,
    });
    return created;
  });
}

async function updateProgram(id, data, actor) {
  return db.withTransaction(async (client) => {
    const res = await client.query(
      `UPDATE programs
       SET department_id = $1, code = $2, name = $3, total_semesters = $4, updated_at = NOW()
       WHERE id = $5
       RETURNING *`,
      [data.departmentId, data.code, data.name, data.totalSemesters, id]
    );
    if (res.rowCount === 0) throw new AppError(404, 'NOT_FOUND', 'Program not found.');
    const updated = res.rows[0];
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'PROGRAM_UPDATED',
      entityType: 'programs',
      entityId: id,
      details: { code: updated.code, name: updated.name, totalSemesters: updated.total_semesters },
      ipAddress: actor.ipAddress,
    });
    return updated;
  });
}

async function deleteProgram(id, actor) {
  return db.withTransaction(async (client) => {
    const res = await client.query('DELETE FROM programs WHERE id = $1 RETURNING id, code', [id]);
    if (res.rowCount === 0) throw new AppError(404, 'NOT_FOUND', 'Program not found.');
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'PROGRAM_DELETED',
      entityType: 'programs',
      entityId: id,
      details: { code: res.rows[0].code },
      ipAddress: actor.ipAddress,
    });
    return { deleted: true, id };
  });
}

/* ---------- Divisions & Teaching Groups ---------- */
async function listDivisions({ programId = null, semester = null } = {}) {
  const conditions = [];
  const params = [];
  if (programId) {
    params.push(programId);
    conditions.push(`d.program_id = $${params.length}`);
  }
  if (semester) {
    params.push(semester);
    conditions.push(`d.semester = $${params.length}`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const res = await db.query(
    `SELECT
       d.id, d.program_id, p.code AS program_code, p.name AS program_name,
       d.academic_year_id, ay.label AS academic_year_label,
       d.semester, d.name, d.stream, d.admission_batch,
       COALESCE(
         JSON_AGG(
           JSON_BUILD_OBJECT(
             'id', tg.id,
             'code', tg.code,
             'group_type', tg.group_type,
             'max_students', tg.max_students,
             'room_code', tg.room_code
           ) ORDER BY tg.code
         ) FILTER (WHERE tg.id IS NOT NULL),
         '[]'::json
       ) AS teaching_groups
     FROM divisions d
     JOIN programs p ON p.id = d.program_id
     LEFT JOIN academic_years ay ON ay.id = d.academic_year_id
     LEFT JOIN teaching_groups tg ON tg.division_id = d.id
     ${where}
     GROUP BY d.id, p.id, ay.id
     ORDER BY p.name ASC, d.semester ASC, d.name ASC`,
    params
  );
  return res.rows;
}

async function createDivision(data, actor) {
  return db.withTransaction(async (client) => {
    const res = await client.query(
      `INSERT INTO divisions (program_id, academic_year_id, semester, name, stream)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [data.programId, data.academicYearId || null, data.semester, data.name, data.stream || '']
    );
    const created = res.rows[0];
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'DIVISION_CREATED',
      entityType: 'divisions',
      entityId: created.id,
      details: { programId: created.program_id, semester: created.semester, name: created.name },
      ipAddress: actor.ipAddress,
    });
    return created;
  });
}

async function deleteDivision(id, actor) {
  return db.withTransaction(async (client) => {
    const res = await client.query('DELETE FROM divisions WHERE id = $1 RETURNING id, name', [id]);
    if (res.rowCount === 0) throw new AppError(404, 'NOT_FOUND', 'Division not found.');
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'DIVISION_DELETED',
      entityType: 'divisions',
      entityId: id,
      details: { name: res.rows[0].name },
      ipAddress: actor.ipAddress,
    });
    return { deleted: true, id };
  });
}

async function createTeachingGroup(data, actor) {
  return db.withTransaction(async (client) => {
    const res = await client.query(
      `INSERT INTO teaching_groups (division_id, code, group_type, max_students, room_code)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [data.divisionId, data.code, data.groupType, data.maxStudents || null, data.roomCode || null]
    );
    const created = res.rows[0];
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'TEACHING_GROUP_CREATED',
      entityType: 'teaching_groups',
      entityId: created.id,
      details: { divisionId: created.division_id, code: created.code, groupType: created.group_type },
      ipAddress: actor.ipAddress,
    });
    return created;
  });
}

async function deleteTeachingGroup(id, actor) {
  return db.withTransaction(async (client) => {
    const res = await client.query('DELETE FROM teaching_groups WHERE id = $1 RETURNING id, code', [id]);
    if (res.rowCount === 0) throw new AppError(404, 'NOT_FOUND', 'Teaching group not found.');
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'TEACHING_GROUP_DELETED',
      entityType: 'teaching_groups',
      entityId: id,
      details: { code: res.rows[0].code },
      ipAddress: actor.ipAddress,
    });
    return { deleted: true, id };
  });
}

/* ---------- Subjects ---------- */
async function listSubjects({ programId = null, semester = null, admissionBatch = null } = {}) {
  const conditions = [];
  const params = [];
  if (programId) {
    params.push(programId);
    conditions.push(`s.program_id = $${params.length}`);
  }
  if (semester) {
    params.push(semester);
    conditions.push(`s.semester = $${params.length}`);
  }
  const normalizedBatch = normalizeBatch(admissionBatch);
  if (normalizedBatch) {
    params.push(normalizedBatch);
    conditions.push(sqlParamBatchMatches(params.length, 's.admission_batch'));
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const res = await db.query(
    `SELECT s.id, s.code, s.name, s.department_id, d.code AS department_code,
            s.program_id, p.name AS program_name, s.semester, s.credits, s.is_elective,
            s.course_type, s.lecture_credits, s.practical_credits,
            s.lecture_hours, s.practical_hours, s.has_practical,
            s.ce_max, s.see_max, s.total_marks,
            s.admission_batch, s.source_document
     FROM subjects s
     JOIN departments d ON d.id = s.department_id
     JOIN programs p ON p.id = s.program_id
     ${where}
     ORDER BY s.admission_batch DESC NULLS LAST, p.name ASC, s.semester ASC, s.code ASC`,
    params
  );
  return res.rows.map((row) => ({
    ...row,
    profile_code: safeResolveProfileCode(row),
  }));
}

async function createSubject(data, actor) {
  const scheme = normalizeSubjectScheme(data);
  return db.withTransaction(async (client) => {
    let res;
    try {
      res = await client.query(
        `INSERT INTO subjects (
           code, name, department_id, program_id, semester, credits, is_elective,
           course_type, lecture_credits, practical_credits, lecture_hours, practical_hours,
           has_practical, ce_max, see_max, total_marks, admission_batch, source_document
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
         RETURNING *`,
        [
          data.code,
          data.name,
          data.departmentId,
          data.programId,
          data.semester,
          scheme.credits,
          Boolean(data.isElective),
          scheme.courseType,
          scheme.lectureCredits,
          scheme.practicalCredits,
          scheme.lectureHours,
          scheme.practicalHours,
          scheme.hasPractical,
          scheme.ceMax,
          scheme.seeMax,
          scheme.totalMarks,
          scheme.admissionBatch,
          scheme.sourceDocument,
        ]
      );
    } catch (err) {
      if (err?.code === '23505') {
        throw new AppError(
          409,
          'DUPLICATE_SUBJECT',
          `Subject ${data.code} already exists for this program${scheme.admissionBatch ? ` (${scheme.admissionBatch} batch)` : ''}.`
        );
      }
      throw err;
    }
    const created = res.rows[0];
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'SUBJECT_CREATED',
      entityType: 'subjects',
      entityId: created.id,
      details: {
        code: created.code,
        name: created.name,
        semester: created.semester,
        courseType: created.course_type,
        profileCode: scheme.profileCode,
        admissionBatch: created.admission_batch,
      },
      ipAddress: actor.ipAddress,
    });
    return { ...created, profile_code: scheme.profileCode };
  });
}

async function updateSubject(id, data, actor) {
  const scheme = normalizeSubjectScheme(data);
  return db.withTransaction(async (client) => {
    let res;
    try {
      res = await client.query(
        `UPDATE subjects
         SET code = $1, name = $2, department_id = $3, program_id = $4, semester = $5,
             credits = $6, is_elective = $7, course_type = $8,
             lecture_credits = $9, practical_credits = $10,
             lecture_hours = $11, practical_hours = $12,
             has_practical = $13, ce_max = $14, see_max = $15, total_marks = $16,
             admission_batch = $17, source_document = $18, updated_at = NOW()
         WHERE id = $19
         RETURNING *`,
        [
          data.code,
          data.name,
          data.departmentId,
          data.programId,
          data.semester,
          scheme.credits,
          Boolean(data.isElective),
          scheme.courseType,
          scheme.lectureCredits,
          scheme.practicalCredits,
          scheme.lectureHours,
          scheme.practicalHours,
          scheme.hasPractical,
          scheme.ceMax,
          scheme.seeMax,
          scheme.totalMarks,
          scheme.admissionBatch,
          scheme.sourceDocument,
          id,
        ]
      );
    } catch (err) {
      if (err?.code === '23505') {
        throw new AppError(
          409,
          'DUPLICATE_SUBJECT',
          `Subject ${data.code} already exists for this program${scheme.admissionBatch ? ` (${scheme.admissionBatch} batch)` : ''}.`
        );
      }
      throw err;
    }
    if (res.rowCount === 0) throw new AppError(404, 'NOT_FOUND', 'Subject not found.');
    const updated = res.rows[0];
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'SUBJECT_UPDATED',
      entityType: 'subjects',
      entityId: id,
      details: {
        code: updated.code,
        name: updated.name,
        semester: updated.semester,
        courseType: updated.course_type,
        profileCode: scheme.profileCode,
        admissionBatch: updated.admission_batch,
      },
      ipAddress: actor.ipAddress,
    });
    return { ...updated, profile_code: scheme.profileCode };
  });
}

async function deleteSubject(id, actor) {
  return db.withTransaction(async (client) => {
    const res = await client.query('DELETE FROM subjects WHERE id = $1 RETURNING id, code', [id]);
    if (res.rowCount === 0) throw new AppError(404, 'NOT_FOUND', 'Subject not found.');
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'SUBJECT_DELETED',
      entityType: 'subjects',
      entityId: id,
      details: { code: res.rows[0].code },
      ipAddress: actor.ipAddress,
    });
    return { deleted: true, id };
  });
}

/* ---------- Users & Profiles ---------- */
async function listUsers({ role = null, query = '' } = {}) {
  const conditions = [];
  const params = [];

  if (role && role !== 'ALL') {
    params.push(role.toUpperCase());
    conditions.push(`r.code = $${params.length}`);
  }
  if (query.trim()) {
    params.push(`%${query.trim().toLowerCase()}%`);
    const idx = params.length;
    conditions.push(`(
      LOWER(u.name) LIKE $${idx}
      OR LOWER(u.email) LIKE $${idx}
      OR LOWER(COALESCE(fp.short_code, '')) LIKE $${idx}
      OR LOWER(COALESCE(sp.roll_number, '')) LIKE $${idx}
    )`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const res = await db.query(
    `SELECT
       u.id, u.name, u.email, u.is_active, u.last_login_at, u.created_at,
       r.id AS role_id, r.code AS role, r.name AS role_name,
       fp.short_code, fp.designation, fp.max_weekly_hours, fp.department_id AS faculty_department_id,
       sp.roll_number, sp.program_id AS student_program_id, sp.semester AS student_semester,
       sp.division_id AS student_division_id, sp.teaching_group_id AS student_group_id
     FROM users u
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN faculty_profiles fp ON fp.user_id = u.id
     LEFT JOIN student_profiles sp ON sp.user_id = u.id
     ${where}
     ORDER BY u.id DESC`,
    params
  );
  return res.rows;
}

async function createUser(data, actor) {
  return db.withTransaction(async (client) => {
    const roleRes = await client.query('SELECT id, code FROM roles WHERE code = $1', [data.roleCode]);
    const role = roleRes.rows[0];
    if (!role) throw new AppError(400, 'VALIDATION_ERROR', `Invalid role code: ${data.roleCode}`);

    const passwordHash = await bcrypt.hash(data.password, 10);
    const userRes = await client.query(
      `INSERT INTO users (name, email, password_hash, role_id, is_active)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, email, role_id, is_active, created_at`,
      [data.name, data.email, passwordHash, role.id, data.isActive !== false]
    );
    const user = userRes.rows[0];

    if (role.code === 'FACULTY' || role.code === 'HOD') {
      if (!data.shortCode || !data.departmentId) {
        throw new AppError(400, 'VALIDATION_ERROR', 'shortCode and departmentId are required for Faculty/HOD accounts.');
      }
      await client.query(
        `INSERT INTO faculty_profiles (user_id, short_code, department_id, designation, max_weekly_hours, phone)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          user.id,
          data.shortCode,
          data.departmentId,
          data.designation || (role.code === 'HOD' ? 'Head of Department' : 'Assistant Professor'),
          data.maxWeeklyHours || 18,
          data.phone || null,
        ]
      );
    }

    if (role.code === 'STUDENT') {
      if (!data.rollNumber || !data.programId || !data.semester) {
        throw new AppError(400, 'VALIDATION_ERROR', 'rollNumber, programId, and semester are required for Student accounts.');
      }
      await client.query(
        `INSERT INTO student_profiles (user_id, roll_number, program_id, semester, division_id, teaching_group_id, phone)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          user.id,
          data.rollNumber,
          data.programId,
          data.semester,
          data.divisionId || null,
          data.teachingGroupId || null,
          data.phone || null,
        ]
      );
    }

    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'USER_CREATED',
      entityType: 'users',
      entityId: user.id,
      details: { email: user.email, role: role.code },
      ipAddress: actor.ipAddress,
    });

    return { ...user, role: role.code };
  });
}

async function updateUser(id, data, actor) {
  return db.withTransaction(async (client) => {
    const existingRes = await client.query(
      `SELECT u.id, u.email, r.code AS current_role
       FROM users u JOIN roles r ON r.id = u.role_id
       WHERE u.id = $1`,
      [id]
    );
    const existing = existingRes.rows[0];
    if (!existing) throw new AppError(404, 'NOT_FOUND', 'User not found.');

    if (Number(id) === actor.id && data.isActive === false) {
      throw new AppError(400, 'INVALID_OPERATION', 'You cannot deactivate your own active account.');
    }

    let roleId = null;
    let nextRoleCode = existing.current_role;
    if (data.roleCode) {
      const roleRes = await client.query('SELECT id, code FROM roles WHERE code = $1', [data.roleCode]);
      if (!roleRes.rows[0]) throw new AppError(400, 'VALIDATION_ERROR', `Invalid role code: ${data.roleCode}`);
      roleId = roleRes.rows[0].id;
      nextRoleCode = roleRes.rows[0].code;
    }

    if (Number(id) === actor.id && nextRoleCode !== actor.role) {
      throw new AppError(400, 'INVALID_OPERATION', 'You cannot change your own role.');
    }

    const updatedRes = await client.query(
      `UPDATE users
       SET name = COALESCE($1, name),
           email = COALESCE($2, email),
           role_id = COALESCE($3, role_id),
           is_active = COALESCE($4, is_active),
           updated_at = NOW()
       WHERE id = $5
       RETURNING id, name, email, is_active, updated_at`,
      [data.name || null, data.email || null, roleId, typeof data.isActive === 'boolean' ? data.isActive : null, id]
    );

    if (data.password) {
      const passwordHash = await bcrypt.hash(data.password, 10);
      await client.query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [passwordHash, id]);
    }

    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'USER_UPDATED',
      entityType: 'users',
      entityId: id,
      details: { role: nextRoleCode, isActive: updatedRes.rows[0].is_active },
      ipAddress: actor.ipAddress,
    });

    return { ...updatedRes.rows[0], role: nextRoleCode };
  });
}

async function deleteUser(id, actor) {
  if (Number(id) === actor.id) {
    throw new AppError(400, 'INVALID_OPERATION', 'You cannot delete your own account.');
  }
  return db.withTransaction(async (client) => {
    const res = await client.query('DELETE FROM users WHERE id = $1 RETURNING id, email', [id]);
    if (res.rowCount === 0) throw new AppError(404, 'NOT_FOUND', 'User not found.');
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'USER_DELETED',
      entityType: 'users',
      entityId: id,
      details: { email: res.rows[0].email },
      ipAddress: actor.ipAddress,
    });
    return { deleted: true, id };
  });
}

/* ---------- Class Allocations ---------- */
async function listAllocations({ programId = null, semester = null, facultyId = null } = {}) {
  const conditions = [];
  const params = [];

  if (programId) {
    params.push(programId);
    conditions.push(`p.id = $${params.length}`);
  }
  if (semester) {
    params.push(semester);
    conditions.push(`d.semester = $${params.length}`);
  }
  if (facultyId) {
    params.push(facultyId);
    conditions.push(`ca.faculty_id = $${params.length}`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const res = await db.query(
    `SELECT
       ca.id,
       ca.academic_year_id,
       ay.label AS academic_year_label,
       ca.faculty_id,
       u.name AS faculty_name,
       fp.short_code AS faculty_code,
       ca.subject_id,
       s.code AS subject_code,
       s.name AS subject_name,
       ca.division_id,
       d.name AS division_name,
       d.semester,
       p.id AS program_id,
       p.name AS program_name,
       ca.teaching_group_id,
       tg.code AS teaching_group_code,
       ca.room_code,
       ca.weekly_hours,
       ca.created_at
     FROM class_allocations ca
     JOIN users u ON u.id = ca.faculty_id
     LEFT JOIN faculty_profiles fp ON fp.user_id = u.id
     JOIN subjects s ON s.id = ca.subject_id
     JOIN divisions d ON d.id = ca.division_id
     JOIN programs p ON p.id = d.program_id
     LEFT JOIN academic_years ay ON ay.id = ca.academic_year_id
     LEFT JOIN teaching_groups tg ON tg.id = ca.teaching_group_id
     ${where}
     ORDER BY p.name ASC, d.semester ASC, d.name ASC, s.code ASC`,
    params
  );
  return res.rows;
}

async function validateAllocationTarget(client, data) {
  const facRes = await client.query(
    `SELECT u.id, r.code AS role
     FROM users u JOIN roles r ON r.id = u.role_id
     WHERE u.id = $1 AND u.is_active = TRUE`,
    [data.facultyId]
  );
  const faculty = facRes.rows[0];
  if (!faculty || !['FACULTY', 'HOD'].includes(faculty.role)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Allocated facultyId must reference an active Faculty or HOD user.');
  }

  const subRes = await client.query('SELECT id, program_id, semester, admission_batch FROM subjects WHERE id = $1', [data.subjectId]);
  const divRes = await client.query('SELECT id, program_id, semester, admission_batch FROM divisions WHERE id = $1', [data.divisionId]);
  if (!subRes.rows[0] || !divRes.rows[0]) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Subject or division not found.');
  }
  if (!matchesBatch(divRes.rows[0].admission_batch, subRes.rows[0].admission_batch)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Selected subject batch (${subRes.rows[0].admission_batch || 'unassigned'}) does not match division batch (${divRes.rows[0].admission_batch}).`
    );
  }

  if (data.teachingGroupId) {
    const tgRes = await client.query(
      'SELECT id, division_id FROM teaching_groups WHERE id = $1',
      [data.teachingGroupId]
    );
    if (!tgRes.rows[0] || tgRes.rows[0].division_id !== data.divisionId) {
      throw new AppError(400, 'VALIDATION_ERROR', 'teachingGroupId must belong to the selected divisionId.');
    }
  }

  return { subject: subRes.rows[0], division: divRes.rows[0] };
}

async function createAllocation(data, actor) {
  return db.withTransaction(async (client) => {
    const target = await validateAllocationTarget(client, data);
    const term = await academicTermService.resolveTermForSemester(client, {
      semester: target.division.semester,
      academicYearId: data.academicYearId || null,
    });
    if (!term) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'No academic term is configured for this allocation. Set up the academic term first.'
      );
    }

    const res = await client.query(
      `INSERT INTO class_allocations
         (academic_year_id, term_id, faculty_id, subject_id, division_id, teaching_group_id, room_code, weekly_hours, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        data.academicYearId || term.academicYearId || null,
        term.id,
        data.facultyId,
        data.subjectId,
        data.divisionId,
        data.teachingGroupId || null,
        data.roomCode || null,
        data.weeklyHours || 4,
        actor.id,
      ]
    );

    const created = res.rows[0];
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'ALLOCATION_CREATED',
      entityType: 'class_allocations',
      entityId: created.id,
      details: {
        termId: term.id,
        termType: term.termType,
        facultyId: created.faculty_id,
        subjectId: created.subject_id,
        divisionId: created.division_id,
        teachingGroupId: created.teaching_group_id,
        roomCode: created.room_code,
      },
      ipAddress: actor.ipAddress,
    });
    return created;
  });
}

async function updateAllocation(id, data, actor) {
  return db.withTransaction(async (client) => {
    const target = await validateAllocationTarget(client, data);
    const term = await academicTermService.resolveTermForSemester(client, {
      semester: target.division.semester,
      academicYearId: data.academicYearId || null,
    });
    if (!term) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'No academic term is configured for this allocation. Set up the academic term first.'
      );
    }

    const res = await client.query(
      `UPDATE class_allocations
       SET academic_year_id = $1, term_id = $2, faculty_id = $3, subject_id = $4, division_id = $5,
           teaching_group_id = $6, room_code = $7, weekly_hours = $8, updated_at = NOW()
       WHERE id = $9
       RETURNING *`,
      [
        data.academicYearId || term.academicYearId || null,
        term.id,
        data.facultyId,
        data.subjectId,
        data.divisionId,
        data.teachingGroupId || null,
        data.roomCode || null,
        data.weeklyHours || 4,
        id,
      ]
    );
    if (res.rowCount === 0) throw new AppError(404, 'NOT_FOUND', 'Class allocation not found.');
    const updated = res.rows[0];
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'ALLOCATION_UPDATED',
      entityType: 'class_allocations',
      entityId: id,
      details: {
        termId: term.id,
        termType: term.termType,
        facultyId: updated.faculty_id,
        subjectId: updated.subject_id,
        divisionId: updated.division_id,
        roomCode: updated.room_code,
      },
      ipAddress: actor.ipAddress,
    });
    return updated;
  });
}

async function deleteAllocation(id, actor) {
  return db.withTransaction(async (client) => {
    const res = await client.query(
      'DELETE FROM class_allocations WHERE id = $1 RETURNING id, faculty_id, subject_id, division_id',
      [id]
    );
    if (res.rowCount === 0) throw new AppError(404, 'NOT_FOUND', 'Class allocation not found.');
    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'ALLOCATION_DELETED',
      entityType: 'class_allocations',
      entityId: id,
      details: res.rows[0],
      ipAddress: actor.ipAddress,
    });
    return { deleted: true, id };
  });
}

/* ---------- Audit Logs ---------- */
async function listAuditLogs({ limit = 40 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 40, 1), 200);
  const res = await db.query(
    `SELECT a.id, a.action, a.entity_type, a.entity_id, a.actor_role, a.details, a.ip_address, a.created_at,
            u.name AS actor_name, u.email AS actor_email
     FROM audit_logs a
     LEFT JOIN users u ON u.id = a.actor_user_id
     ORDER BY a.created_at DESC
     LIMIT $1`,
    [safeLimit]
  );
  return res.rows;
}

module.exports = {
  getOverview,
  listRoles,
  listPermissions,
  updateRolePermissions,
  listDepartments,
  createDepartment,
  updateDepartment,
  deleteDepartment,
  listAcademicYears,
  createAcademicYear,
  updateAcademicYear,
  deleteAcademicYear,
  listAcademicTerms,
  activateAcademicTerm,
  listPrograms,
  createProgram,
  updateProgram,
  deleteProgram,
  listDivisions,
  createDivision,
  deleteDivision,
  createTeachingGroup,
  deleteTeachingGroup,
  listSubjects,
  normalizeSubjectScheme,
  createSubject,
  updateSubject,
  deleteSubject,
  listUsers,
  createUser,
  updateUser,
  deleteUser,
  listAllocations,
  createAllocation,
  updateAllocation,
  deleteAllocation,
  listAuditLogs,
};
