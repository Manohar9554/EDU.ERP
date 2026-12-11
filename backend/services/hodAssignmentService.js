const db = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { recordAudit } = require('../utils/audit');
const { resolveDepartmentId } = require('./hodFacultyService');

function computeWorkloadProjection(currentHours, addedHours, maxWeeklyHours = 18, previousHours = 0) {
  const current = Math.max(0, Number(currentHours || 0) - Number(previousHours || 0));
  const added = Number(addedHours || 0);
  const max = Number(maxWeeklyHours || 18);
  const projected = current + added;
  return {
    currentHours: current,
    projectedHours: projected,
    maxWeeklyHours: max,
    overload: projected > max,
  };
}

function formatAllocationRow(row) {
  const maxHours = Number(row.faculty_max_hours || 18);
  const facultyTotal = Number(row.faculty_allocated_hours || 0);
  return {
    id: row.id,
    academicYearId: row.academic_year_id,
    academicYearLabel: row.academic_year_label || null,
    facultyId: row.faculty_id,
    facultyName: row.faculty_name,
    facultyCode: row.faculty_code || null,
    facultyMaxHours: maxHours,
    facultyAllocatedHours: facultyTotal,
    overload: facultyTotal > maxHours,
    subjectId: row.subject_id,
    subjectCode: row.subject_code,
    subjectName: row.subject_name,
    divisionId: row.division_id,
    divisionName: row.division_name,
    semester: row.semester,
    programId: row.program_id,
    programCode: row.program_code,
    programName: row.program_name,
    teachingGroupId: row.teaching_group_id,
    teachingGroupCode: row.teaching_group_code || null,
    teachingGroupType: row.teaching_group_type || null,
    roomCode: row.room_code || null,
    weeklyHours: Number(row.weekly_hours || 0),
    createdAt: row.created_at,
  };
}

async function getMeta(actorUserId) {
  const deptId = await resolveDepartmentId(actorUserId);
  if (!deptId) {
    return { academicYears: [], programs: [], divisions: [], subjects: [], faculty: [] };
  }

  const [ayRes, progRes, divRes, subRes, facRes] = await Promise.all([
    db.query(
      `SELECT id, label, is_active
       FROM academic_years
       ORDER BY is_active DESC, label DESC`
    ),
    db.query(
      `SELECT id, code, name, total_semesters AS "totalSemesters"
       FROM programs
       WHERE department_id = $1
       ORDER BY name ASC`,
      [deptId]
    ),
    db.query(
      `SELECT
         d.id,
         d.program_id AS "programId",
         p.name AS "programName",
         d.academic_year_id AS "academicYearId",
         d.semester,
         d.name,
         d.stream,
         COALESCE(
           JSON_AGG(
             JSON_BUILD_OBJECT(
               'id', tg.id,
               'code', tg.code,
               'groupType', tg.group_type,
               'roomCode', tg.room_code
             ) ORDER BY tg.code
           ) FILTER (WHERE tg.id IS NOT NULL),
           '[]'::json
         ) AS "teachingGroups"
       FROM divisions d
       JOIN programs p ON p.id = d.program_id
       LEFT JOIN teaching_groups tg ON tg.division_id = d.id
       WHERE p.department_id = $1
       GROUP BY d.id, p.id
       ORDER BY p.name ASC, d.semester ASC, d.name ASC`,
      [deptId]
    ),
    db.query(
      `SELECT
         s.id,
         s.code,
         s.name,
         s.program_id AS "programId",
         p.name AS "programName",
         s.semester,
         s.credits,
         s.is_elective AS "isElective"
       FROM subjects s
       JOIN programs p ON p.id = s.program_id
       WHERE s.department_id = $1
       ORDER BY p.name ASC, s.semester ASC, s.code ASC`,
      [deptId]
    ),
    db.query(
      `SELECT
         u.id,
         u.name,
         fp.short_code AS "shortCode",
         fp.designation,
         fp.max_weekly_hours AS "maxWeeklyHours",
         COALESCE(SUM(ca.weekly_hours), 0)::int AS "allocatedHours",
         COUNT(ca.id)::int AS "allocationCount"
       FROM users u
       JOIN roles r ON r.id = u.role_id
       JOIN faculty_profiles fp ON fp.user_id = u.id
       LEFT JOIN class_allocations ca ON ca.faculty_id = u.id
       WHERE fp.department_id = $1 AND u.is_active = TRUE AND r.code IN ('FACULTY', 'HOD')
       GROUP BY u.id, fp.id
       ORDER BY u.name ASC`,
      [deptId]
    ),
  ]);

  return {
    academicYears: ayRes.rows,
    programs: progRes.rows,
    divisions: divRes.rows,
    subjects: subRes.rows,
    faculty: facRes.rows,
  };
}

async function fetchAllocationById(client, allocationId, deptId) {
  const res = await client.query(
    `SELECT
       ca.id,
       ca.academic_year_id,
       ay.label AS academic_year_label,
       ca.faculty_id,
       u.name AS faculty_name,
       fp.short_code AS faculty_code,
       fp.max_weekly_hours AS faculty_max_hours,
       (SELECT COALESCE(SUM(ca2.weekly_hours), 0)::int FROM class_allocations ca2 WHERE ca2.faculty_id = ca.faculty_id) AS faculty_allocated_hours,
       ca.subject_id,
       s.code AS subject_code,
       s.name AS subject_name,
       ca.division_id,
       d.name AS division_name,
       d.semester,
       p.id AS program_id,
       p.code AS program_code,
       p.name AS program_name,
       ca.teaching_group_id,
       tg.code AS teaching_group_code,
       tg.group_type AS teaching_group_type,
       ca.room_code,
       ca.weekly_hours,
       ca.created_at
     FROM class_allocations ca
     JOIN users u ON u.id = ca.faculty_id
     JOIN faculty_profiles fp ON fp.user_id = u.id
     JOIN subjects s ON s.id = ca.subject_id
     JOIN divisions d ON d.id = ca.division_id
     JOIN programs p ON p.id = d.program_id
     LEFT JOIN academic_years ay ON ay.id = ca.academic_year_id
     LEFT JOIN teaching_groups tg ON tg.id = ca.teaching_group_id
     WHERE ca.id = $1 AND s.department_id = $2
     LIMIT 1`,
    [allocationId, deptId]
  );
  return res.rows[0] || null;
}

async function listAllocations(actorUserId, { programId = null, semester = null, facultyId = null, query = '' } = {}) {
  const deptId = await resolveDepartmentId(actorUserId);
  if (!deptId) return { allocations: [] };

  const params = [deptId];
  const conditions = ['s.department_id = $1'];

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
  if (query.trim()) {
    params.push(`%${query.trim().toLowerCase()}%`);
    const idx = params.length;
    conditions.push(`(
      LOWER(u.name) LIKE $${idx}
      OR LOWER(fp.short_code) LIKE $${idx}
      OR LOWER(s.code) LIKE $${idx}
      OR LOWER(s.name) LIKE $${idx}
      OR LOWER(d.name) LIKE $${idx}
      OR LOWER(COALESCE(tg.code, '')) LIKE $${idx}
    )`);
  }

  const res = await db.query(
    `SELECT
       ca.id,
       ca.academic_year_id,
       ay.label AS academic_year_label,
       ca.faculty_id,
       u.name AS faculty_name,
       fp.short_code AS faculty_code,
       fp.max_weekly_hours AS faculty_max_hours,
       COALESCE(faculty_load.allocated_hours, 0)::int AS faculty_allocated_hours,
       ca.subject_id,
       s.code AS subject_code,
       s.name AS subject_name,
       ca.division_id,
       d.name AS division_name,
       d.semester,
       p.id AS program_id,
       p.code AS program_code,
       p.name AS program_name,
       ca.teaching_group_id,
       tg.code AS teaching_group_code,
       tg.group_type AS teaching_group_type,
       ca.room_code,
       ca.weekly_hours,
       ca.created_at
     FROM class_allocations ca
     JOIN users u ON u.id = ca.faculty_id
     JOIN faculty_profiles fp ON fp.user_id = u.id
     JOIN subjects s ON s.id = ca.subject_id
     JOIN divisions d ON d.id = ca.division_id
     JOIN programs p ON p.id = d.program_id
     LEFT JOIN academic_years ay ON ay.id = ca.academic_year_id
     LEFT JOIN teaching_groups tg ON tg.id = ca.teaching_group_id
     LEFT JOIN LATERAL (
       SELECT SUM(ca2.weekly_hours) AS allocated_hours
       FROM class_allocations ca2
       WHERE ca2.faculty_id = ca.faculty_id
     ) faculty_load ON TRUE
     WHERE ${conditions.join(' AND ')}
     ORDER BY p.name ASC, d.semester ASC, d.name ASC, s.code ASC`,
    params
  );

  return { allocations: res.rows.map(formatAllocationRow) };
}

async function validateScopedAllocation(client, deptId, data, existingAllocation = null) {
  const facRes = await client.query(
    `SELECT u.id, u.name, fp.max_weekly_hours,
            COALESCE(SUM(ca.weekly_hours), 0)::int AS current_hours
     FROM users u
     JOIN roles r ON r.id = u.role_id
     JOIN faculty_profiles fp ON fp.user_id = u.id
     LEFT JOIN class_allocations ca ON ca.faculty_id = u.id
     WHERE u.id = $1 AND u.is_active = TRUE AND fp.department_id = $2 AND r.code IN ('FACULTY', 'HOD')
     GROUP BY u.id, fp.id`,
    [data.facultyId, deptId]
  );
  const faculty = facRes.rows[0];
  if (!faculty) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Faculty member must be an active member of your department.');
  }

  const subRes = await client.query(
    `SELECT id, code, name, program_id, semester
     FROM subjects
     WHERE id = $1 AND department_id = $2`,
    [data.subjectId, deptId]
  );
  const subject = subRes.rows[0];
  if (!subject) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Subject does not belong to your department.');
  }

  const divRes = await client.query(
    `SELECT d.id, d.name, d.program_id, d.semester
     FROM divisions d
     JOIN programs p ON p.id = d.program_id
     WHERE d.id = $1 AND p.department_id = $2`,
    [data.divisionId, deptId]
  );
  const division = divRes.rows[0];
  if (!division) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Division does not belong to your department.');
  }

  if (subject.program_id !== division.program_id || subject.semester !== division.semester) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Subject and division must belong to the same program and semester.'
    );
  }

  if (data.teachingGroupId) {
    const tgRes = await client.query(
      `SELECT id, division_id
       FROM teaching_groups
       WHERE id = $1 AND division_id = $2`,
      [data.teachingGroupId, data.divisionId]
    );
    if (!tgRes.rows[0]) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Teaching group does not belong to the selected division.');
    }
  }

  const dupRes = await client.query(
    `SELECT ca.id, u.name AS faculty_name
     FROM class_allocations ca
     JOIN users u ON u.id = ca.faculty_id
     WHERE ca.subject_id = $1
       AND ca.division_id = $2
       AND COALESCE(ca.teaching_group_id, 0) = COALESCE($3, 0)
       AND ($4::int IS NULL OR ca.id <> $4)`,
    [data.subjectId, data.divisionId, data.teachingGroupId || null, existingAllocation?.id || null]
  );
  if (dupRes.rowCount > 0) {
    throw new AppError(
      409,
      'ALLOCATION_CONFLICT',
      `Already assigned to ${dupRes.rows[0].faculty_name}. End or edit the existing assignment first.`
    );
  }

  const previousHours =
    existingAllocation && existingAllocation.faculty_id === data.facultyId
      ? existingAllocation.weekly_hours
      : 0;

  return computeWorkloadProjection(
    faculty.current_hours,
    data.weeklyHours,
    faculty.max_weekly_hours,
    previousHours
  );
}

async function createAllocation(data, actor) {
  const deptId = await resolveDepartmentId(actor.id);
  if (!deptId) {
    throw new AppError(400, 'VALIDATION_ERROR', 'No department is assigned to this HOD account.');
  }

  return db.withTransaction(async (client) => {
    const workload = await validateScopedAllocation(client, deptId, data, null);

    let academicYearId = data.academicYearId;
    if (!academicYearId) {
      const ayRes = await client.query('SELECT id FROM academic_years WHERE is_active = TRUE LIMIT 1');
      academicYearId = ayRes.rows[0]?.id || null;
    }

    const insertRes = await client.query(
      `INSERT INTO class_allocations
         (academic_year_id, faculty_id, subject_id, division_id, teaching_group_id, room_code, weekly_hours, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [
        academicYearId,
        data.facultyId,
        data.subjectId,
        data.divisionId,
        data.teachingGroupId || null,
        data.roomCode || null,
        data.weeklyHours,
        actor.id,
      ]
    );
    const createdId = insertRes.rows[0].id;

    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'ALLOCATION_CREATED',
      entityType: 'class_allocations',
      entityId: createdId,
      details: {
        departmentId: deptId,
        facultyId: data.facultyId,
        subjectId: data.subjectId,
        divisionId: data.divisionId,
        teachingGroupId: data.teachingGroupId || null,
        roomCode: data.roomCode || null,
        weeklyHours: data.weeklyHours,
        workloadOverload: workload.overload,
      },
      ipAddress: actor.ipAddress,
    });

    const row = await fetchAllocationById(client, createdId, deptId);
    return { allocation: formatAllocationRow(row), workload };
  });
}

async function updateAllocation(allocationId, data, actor) {
  const deptId = await resolveDepartmentId(actor.id);
  if (!deptId) {
    throw new AppError(400, 'VALIDATION_ERROR', 'No department is assigned to this HOD account.');
  }

  return db.withTransaction(async (client) => {
    const existing = await fetchAllocationById(client, allocationId, deptId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Assignment not found in your department.');
    }

    const merged = {
      academicYearId: data.academicYearId !== undefined ? data.academicYearId : existing.academic_year_id,
      facultyId: data.facultyId !== undefined ? data.facultyId : existing.faculty_id,
      subjectId: data.subjectId !== undefined ? data.subjectId : existing.subject_id,
      divisionId: data.divisionId !== undefined ? data.divisionId : existing.division_id,
      teachingGroupId:
        data.teachingGroupId !== undefined ? data.teachingGroupId : existing.teaching_group_id,
      roomCode: data.roomCode !== undefined ? data.roomCode : existing.room_code,
      weeklyHours: data.weeklyHours !== undefined ? data.weeklyHours : existing.weekly_hours,
    };

    const workload = await validateScopedAllocation(client, deptId, merged, existing);

    await client.query(
      `UPDATE class_allocations
       SET academic_year_id = $1,
           faculty_id = $2,
           subject_id = $3,
           division_id = $4,
           teaching_group_id = $5,
           room_code = $6,
           weekly_hours = $7,
           updated_at = NOW()
       WHERE id = $8`,
      [
        merged.academicYearId || null,
        merged.facultyId,
        merged.subjectId,
        merged.divisionId,
        merged.teachingGroupId || null,
        merged.roomCode || null,
        merged.weeklyHours,
        allocationId,
      ]
    );

    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'ALLOCATION_UPDATED',
      entityType: 'class_allocations',
      entityId: allocationId,
      details: {
        departmentId: deptId,
        facultyId: merged.facultyId,
        subjectId: merged.subjectId,
        divisionId: merged.divisionId,
        teachingGroupId: merged.teachingGroupId || null,
        roomCode: merged.roomCode || null,
        weeklyHours: merged.weeklyHours,
        workloadOverload: workload.overload,
      },
      ipAddress: actor.ipAddress,
    });

    const row = await fetchAllocationById(client, allocationId, deptId);
    return { allocation: formatAllocationRow(row), workload };
  });
}

async function deleteAllocation(allocationId, actor) {
  const deptId = await resolveDepartmentId(actor.id);
  if (!deptId) {
    throw new AppError(400, 'VALIDATION_ERROR', 'No department is assigned to this HOD account.');
  }

  return db.withTransaction(async (client) => {
    const existing = await fetchAllocationById(client, allocationId, deptId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Assignment not found in your department.');
    }

    await client.query('DELETE FROM class_allocations WHERE id = $1', [allocationId]);

    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'ALLOCATION_DELETED',
      entityType: 'class_allocations',
      entityId: allocationId,
      details: {
        departmentId: deptId,
        facultyId: existing.faculty_id,
        subjectCode: existing.subject_code,
        divisionName: existing.division_name,
        teachingGroupCode: existing.teaching_group_code || null,
      },
      ipAddress: actor.ipAddress,
    });

    return { deleted: true, id: allocationId };
  });
}

module.exports = {
  computeWorkloadProjection,
  createAllocation,
  deleteAllocation,
  formatAllocationRow,
  getMeta,
  listAllocations,
  updateAllocation,
};
