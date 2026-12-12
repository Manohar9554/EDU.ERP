const db = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { recordAudit } = require('../utils/audit');
const { matchesBatch } = require('../utils/batchScope');
const {
  assertSemesterMatchesTerm,
  buildAllocationOrder,
  normalizeTermFilter,
  normalizeTermType,
  termTypeFromSemester,
} = require('../utils/academicTerm');
const academicTermService = require('./academicTermService');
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

function assertWorkloadCap(projection, facultyName = 'Faculty', termLabel = 'selected term') {
  if (!projection?.overload) return projection;
  throw new AppError(
    409,
    'WORKLOAD_CAP_EXCEEDED',
    `${facultyName} would reach ${projection.projectedHours}/${projection.maxWeeklyHours} weekly hours in the ${termLabel}. Reduce the hours or end another assignment first.`
  );
}

function formatAllocationRow(row) {
  const maxHours = Number(row.faculty_max_hours || 18);
  const facultyTotal = Number(row.faculty_allocated_hours || 0);
  return {
    id: row.id,
    academicYearId: row.academic_year_id,
    academicYearLabel: row.academic_year_label || null,
    termId: row.term_id || null,
    termType: row.term_type || null,
    termLabel: row.term_type
      ? `${row.term_type === 'ODD' ? 'Odd' : 'Even'} term`
      : null,
    termAcademicYearLabel: row.term_academic_year_label || null,
    facultyId: row.faculty_id,
    facultyName: row.faculty_name,
    facultyCode: row.faculty_code || null,
    facultyMaxHours: maxHours,
    facultyAllocatedHours: facultyTotal,
    overload: facultyTotal > maxHours,
    subjectId: row.subject_id,
    subjectCode: row.subject_code,
    subjectName: row.subject_name,
    subjectBatch: row.subject_admission_batch || null,
    divisionId: row.division_id,
    divisionName: row.division_name,
    divisionBatch: row.division_admission_batch || null,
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

function termWorkloadPayload(workload) {
  const { term, academicYearId, ...projection } = workload;
  return {
    ...projection,
    academicYearId,
    termId: term?.id || null,
    termType: term?.termType || null,
    termLabel: term?.termLabel || null,
    termAcademicYearLabel: term?.academicYearLabel || null,
  };
}

async function getMeta(actorUserId, { term = null } = {}) {
  const deptId = await resolveDepartmentId(actorUserId);
  if (!deptId) {
    return {
      academicYears: [],
      programs: [],
      divisions: [],
      subjects: [],
      faculty: [],
      terms: [],
      activeTerm: null,
      selectedTerm: null,
    };
  }

  const activeTerm = await academicTermService.getActiveTerm(db);
  const termFilter = term ? normalizeTermFilter(term) : 'ALL';
  let selectedTerm = activeTerm;
  if (termFilter !== 'ALL') {
    selectedTerm =
      (await academicTermService.resolveTermRow(db, {
        termType: termFilter,
        academicYearId: activeTerm?.academicYearId || null,
      })) || activeTerm;
  }
  const termId = selectedTerm?.id || null;

  const [terms, ayRes, progRes, divRes, subRes, facRes, termHoursRes] = await Promise.all([
    academicTermService.listTerms(db),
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
         d.admission_batch AS "admissionBatch",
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
         s.is_elective AS "isElective",
         s.admission_batch AS "admissionBatch",
         s.source_document AS "sourceDocument"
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
         COALESCE(SUM(ca.weekly_hours) FILTER (WHERE ($2::int IS NULL OR ca.term_id = $2)), 0)::int AS "allocatedHours",
         COUNT(ca.id) FILTER (WHERE ($2::int IS NULL OR ca.term_id = $2))::int AS "allocationCount"
       FROM users u
       JOIN roles r ON r.id = u.role_id
       JOIN faculty_profiles fp ON fp.user_id = u.id
       LEFT JOIN class_allocations ca ON ca.faculty_id = u.id
       WHERE fp.department_id = $1 AND u.is_active = TRUE AND r.code IN ('FACULTY', 'HOD')
       GROUP BY u.id, fp.id
       ORDER BY u.name ASC`,
      [deptId, termId]
    ),
    db.query(
      `SELECT
         ca.faculty_id AS "facultyId",
         t.academic_year_id AS "academicYearId",
         t.term_type AS "termType",
         COALESCE(SUM(ca.weekly_hours), 0)::int AS hours
       FROM class_allocations ca
       JOIN academic_terms t ON t.id = ca.term_id
       JOIN faculty_profiles fp ON fp.user_id = ca.faculty_id
       WHERE fp.department_id = $1
       GROUP BY ca.faculty_id, t.academic_year_id, t.term_type`,
      [deptId]
    ),
  ]);

  const hoursMapByFaculty = new Map();
  for (const row of termHoursRes.rows) {
    if (!hoursMapByFaculty.has(row.facultyId)) {
      hoursMapByFaculty.set(row.facultyId, {});
    }
    hoursMapByFaculty.get(row.facultyId)[`${row.academicYearId}:${row.termType}`] = Number(row.hours || 0);
  }

  const faculty = facRes.rows.map((f) => ({
    ...f,
    termHoursByKey: hoursMapByFaculty.get(f.id) || {},
  }));

  return {
    academicYears: ayRes.rows,
    programs: progRes.rows,
    divisions: divRes.rows,
    subjects: subRes.rows,
    faculty,
    terms,
    activeTerm,
    selectedTerm,
  };
}

async function fetchAllocationById(client, allocationId, deptId) {
  const res = await client.query(
    `SELECT
       ca.id,
       ca.academic_year_id,
       ay.label AS academic_year_label,
       ca.term_id,
       t.term_type,
       tay.label AS term_academic_year_label,
       ca.faculty_id,
       u.name AS faculty_name,
       fp.short_code AS faculty_code,
       fp.max_weekly_hours AS faculty_max_hours,
       (SELECT COALESCE(SUM(ca2.weekly_hours), 0)::int
        FROM class_allocations ca2
        WHERE ca2.faculty_id = ca.faculty_id
          AND ca2.term_id IS NOT DISTINCT FROM ca.term_id) AS faculty_allocated_hours,
       ca.subject_id,
       s.code AS subject_code,
       s.name AS subject_name,
       s.admission_batch AS subject_admission_batch,
       ca.division_id,
       d.name AS division_name,
       d.admission_batch AS division_admission_batch,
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
     LEFT JOIN academic_terms t ON t.id = ca.term_id
     LEFT JOIN academic_years tay ON tay.id = t.academic_year_id
     LEFT JOIN teaching_groups tg ON tg.id = ca.teaching_group_id
     WHERE ca.id = $1 AND s.department_id = $2
     LIMIT 1`,
    [allocationId, deptId]
  );
  return res.rows[0] || null;
}

async function listAllocations(
  actorUserId,
  {
    term = 'all',
    programId = null,
    semester = null,
    facultyId = null,
    query = '',
    sort = 'semester',
    order = 'asc',
  } = {}
) {
  const deptId = await resolveDepartmentId(actorUserId);
  if (!deptId) return { allocations: [], term: null };

  // Validate the sort whitelist before touching the database. Raw input never reaches SQL.
  const orderBy = buildAllocationOrder(sort, order);
  const termFilter = normalizeTermFilter(term);

  let selectedTerm = null;
  if (termFilter !== 'ALL') {
    selectedTerm = await academicTermService.resolveTermRow(db, { termType: termFilter });
    if (!selectedTerm) return { allocations: [], term: null };
  }

  const params = [deptId];
  const conditions = ['s.department_id = $1'];

  if (selectedTerm) {
    params.push(selectedTerm.id);
    conditions.push(`ca.term_id = $${params.length}`);
  }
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

  const loadTermId = selectedTerm?.id || null;
  const loadParamIndex = params.length + 1;
  const loadSql = `LEFT JOIN LATERAL (
    SELECT SUM(ca2.weekly_hours) AS allocated_hours
    FROM class_allocations ca2
    WHERE ca2.faculty_id = ca.faculty_id
      AND (
        ($${loadParamIndex}::int IS NOT NULL AND ca2.term_id = $${loadParamIndex})
        OR ($${loadParamIndex}::int IS NULL AND ca2.term_id IS NOT DISTINCT FROM ca.term_id)
      )
  ) faculty_load ON TRUE`;

  const res = await db.query(
    `SELECT
       ca.id,
       ca.academic_year_id,
       ay.label AS academic_year_label,
       ca.term_id,
       t.term_type,
       tay.label AS term_academic_year_label,
       ca.faculty_id,
       u.name AS faculty_name,
       fp.short_code AS faculty_code,
       fp.max_weekly_hours AS faculty_max_hours,
       COALESCE(faculty_load.allocated_hours, 0)::int AS faculty_allocated_hours,
       ca.subject_id,
       s.code AS subject_code,
       s.name AS subject_name,
       s.admission_batch AS subject_admission_batch,
       ca.division_id,
       d.name AS division_name,
       d.admission_batch AS division_admission_batch,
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
     LEFT JOIN academic_terms t ON t.id = ca.term_id
     LEFT JOIN academic_years tay ON tay.id = t.academic_year_id
     LEFT JOIN teaching_groups tg ON tg.id = ca.teaching_group_id
     ${loadSql}
     WHERE ${conditions.join(' AND ')}
     ${orderBy}`,
    [...params, loadTermId]
  );

  return { allocations: res.rows.map(formatAllocationRow), term: selectedTerm };
}

async function validateScopedAllocation(client, deptId, data, existingAllocation = null) {
  const facRes = await client.query(
    `SELECT u.id, u.name, fp.max_weekly_hours
     FROM users u
     JOIN roles r ON r.id = u.role_id
     JOIN faculty_profiles fp ON fp.user_id = u.id
     WHERE u.id = $1 AND u.is_active = TRUE AND fp.department_id = $2 AND r.code IN ('FACULTY', 'HOD')`,
    [data.facultyId, deptId]
  );
  const faculty = facRes.rows[0];
  if (!faculty) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Faculty member must be an active member of your department.');
  }

  const subRes = await client.query(
    `SELECT id, code, name, program_id, semester, admission_batch
     FROM subjects
     WHERE id = $1 AND department_id = $2`,
    [data.subjectId, deptId]
  );
  const subject = subRes.rows[0];
  if (!subject) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Subject does not belong to your department.');
  }

  const divRes = await client.query(
    `SELECT d.id, d.name, d.program_id, d.semester, d.admission_batch, d.academic_year_id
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

  const requestedTerm = data.term ? normalizeTermType(data.term) : null;
  if (requestedTerm) {
    assertSemesterMatchesTerm(subject.semester, requestedTerm);
  }

  if (!matchesBatch(division.admission_batch, subject.admission_batch)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Subject ${subject.code} (${subject.admission_batch || 'unassigned'}) does not match division batch (${division.admission_batch}).`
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

  let academicYearId =
    data.academicYearId || existingAllocation?.academic_year_id || division.academic_year_id || null;
  if (!academicYearId) {
    const ayRes = await client.query(
      'SELECT id FROM academic_years ORDER BY is_active DESC, label DESC LIMIT 1'
    );
    academicYearId = ayRes.rows[0]?.id || null;
  }

  const term = await academicTermService.resolveTermForSemester(client, {
    semester: division.semester,
    academicYearId,
  });
  if (!term) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'No academic term is configured for this allocation. Ask an administrator to set up the academic term.'
    );
  }

  // The semester parity is authoritative. An explicit term must agree with it.
  if (term.termType !== termTypeFromSemester(division.semester)) {
    throw new AppError(
      400,
      'TERM_MISMATCH',
      `Semester ${division.semester} is an ${termTypeFromSemester(division.semester) === 'ODD' ? 'Odd' : 'Even'}-term semester.`
    );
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

  const loadRes = await client.query(
    `SELECT COALESCE(SUM(ca.weekly_hours), 0)::int AS current_hours
     FROM class_allocations ca
     WHERE ca.faculty_id = $1 AND ca.term_id = $2`,
    [data.facultyId, term.id]
  );

  const previousHours =
    existingAllocation &&
    existingAllocation.faculty_id === data.facultyId &&
    existingAllocation.term_id === term.id
      ? existingAllocation.weekly_hours
      : 0;

  const projection = computeWorkloadProjection(
    loadRes.rows[0]?.current_hours,
    data.weeklyHours,
    faculty.max_weekly_hours,
    previousHours
  );
  assertWorkloadCap(projection, faculty.name, term.termLabel);

  return {
    ...projection,
    academicYearId,
    term,
  };
}

async function createAllocation(data, actor) {
  const deptId = await resolveDepartmentId(actor.id);
  if (!deptId) {
    throw new AppError(400, 'VALIDATION_ERROR', 'No department is assigned to this HOD account.');
  }

  return db.withTransaction(async (client) => {
    const workload = await validateScopedAllocation(client, deptId, data, null);

    const insertRes = await client.query(
      `INSERT INTO class_allocations
         (academic_year_id, term_id, faculty_id, subject_id, division_id, teaching_group_id, room_code, weekly_hours, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [
        workload.academicYearId || null,
        workload.term.id,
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
        termId: workload.term.id,
        termType: workload.term.termType,
        academicYearId: workload.academicYearId,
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
    return { allocation: formatAllocationRow(row), workload: termWorkloadPayload(workload) };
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
      term: data.term !== undefined ? data.term : existing.term_type,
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
           term_id = $2,
           faculty_id = $3,
           subject_id = $4,
           division_id = $5,
           teaching_group_id = $6,
           room_code = $7,
           weekly_hours = $8,
           updated_at = NOW()
       WHERE id = $9`,
      [
        workload.academicYearId || null,
        workload.term.id,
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
        termId: workload.term.id,
        termType: workload.term.termType,
        previousTermId: existing.term_id || null,
        academicYearId: workload.academicYearId,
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
    return { allocation: formatAllocationRow(row), workload: termWorkloadPayload(workload) };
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
        termId: existing.term_id || null,
        termType: existing.term_type || null,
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
  assertWorkloadCap,
  computeWorkloadProjection,
  createAllocation,
  deleteAllocation,
  formatAllocationRow,
  getMeta,
  listAllocations,
  updateAllocation,
};
