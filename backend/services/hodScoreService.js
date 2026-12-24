const db = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { recordAudit } = require('../utils/audit');
const { sqlBatchMatches } = require('../utils/batchScope');
const { resolveDepartmentId } = require('./hodFacultyService');
const {
  resolveProfileCode,
  validateProfileAgainstSubject,
  extractInputFields,
  evaluateProfileScore,
  loadAssessmentProfile,
} = require('./assessmentProfileService');
const { notifyMarksApproved } = require('./notificationService');

async function requireHodDept(hodUserId) {
  const deptId = await resolveDepartmentId(hodUserId);
  if (!deptId) {
    throw new AppError(403, 'FORBIDDEN', 'HOD department assignment is required.');
  }
  return deptId;
}

async function fetchScopeMarksMap(client, subjectId, studentIds) {
  const byStudent = new Map();
  if (!studentIds.length) return byStudent;

  const res = await client.query(
    `SELECT m.student_profile_id, m.component_key, m.raw_value, m.updated_at,
            u.name AS updated_by_name
     FROM student_subject_component_marks m
     LEFT JOIN users u ON u.id = m.updated_by
     WHERE m.subject_id = $1 AND m.student_profile_id = ANY($2::int[])`,
    [subjectId, studentIds]
  );

  for (const row of res.rows) {
    if (!byStudent.has(row.student_profile_id)) {
      byStudent.set(row.student_profile_id, { marks: {}, meta: {} });
    }
    const bucket = byStudent.get(row.student_profile_id);
    const val =
      row.raw_value === undefined || row.raw_value === null || row.raw_value === ''
        ? null
        : row.raw_value;
    bucket.marks[row.component_key] = val;
    bucket.meta[row.component_key] = {
      status: val !== null ? 'ENTERED' : 'PENDING',
      updatedBy: row.updated_by_name || null,
      updatedAt: row.updated_at || null,
    };
  }
  return byStudent;
}

async function loadScopeStudentsAndEvaluations(client, scopeRow) {
  const profileCode = resolveProfileCode(scopeRow);
  const { profile, components } = await loadAssessmentProfile(client, profileCode);
  validateProfileAgainstSubject(scopeRow, profile, components);
  const inputFields = extractInputFields(components);

  const studentsRes = await client.query(
    `SELECT sp.id AS student_profile_id, sp.roll_number, u.name AS student_name,
            tg.code AS teaching_group_code,
            COUNT(ar.id) FILTER (WHERE ar.status = 'P')::int AS present_classes,
            COUNT(ar.id) FILTER (WHERE ar.status IN ('P', 'A'))::int AS total_classes
     FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     LEFT JOIN teaching_groups tg ON tg.id = sp.teaching_group_id
     LEFT JOIN attendance_records ar
       ON ar.student_profile_id = sp.id AND ar.subject_id = $1
     WHERE sp.division_id = $2
       AND u.is_active = TRUE
       AND ${sqlBatchMatches('sp.admission_batch', '$3::text')}
     GROUP BY sp.id, sp.roll_number, u.name, tg.code
     ORDER BY sp.roll_number ASC`,
    [scopeRow.subject_id, scopeRow.division_id, scopeRow.admission_batch || null]
  );

  const studentIds = studentsRes.rows.map((r) => r.student_profile_id);
  const storedByStudent = await fetchScopeMarksMap(client, scopeRow.subject_id, studentIds);

  const students = studentsRes.rows.map((r) => {
    const present = Number(r.present_classes || 0);
    const total = Number(r.total_classes || 0);
    const attPct = total > 0 ? Math.round((present * 100) / total) : 0;
    const stored = storedByStudent.get(r.student_profile_id) || { marks: {}, meta: {} };

    const marks = {};
    const meta = {};
    for (const f of inputFields) {
      const val = stored.marks[f.k] ?? null;
      marks[f.k] = val;
      meta[f.k] = stored.meta[f.k] || {
        status: val !== null ? 'ENTERED' : 'PENDING',
        updatedBy: null,
        updatedAt: null,
      };
    }

    const calc = evaluateProfileScore(marks, components, attPct, scopeRow.ce_max);
    return {
      studentProfileId: r.student_profile_id,
      roll: r.roll_number,
      name: r.student_name,
      teachingGroupCode: r.teaching_group_code || null,
      att: attPct,
      attClasses: { present, total },
      marks,
      meta,
      calc,
    };
  });

  const allComplete = students.length > 0 && students.every((st) => st.calc.isComplete);
  return { profile, components, inputFields, students, allComplete };
}

async function listApprovalQueue(
  hodUserId,
  { status = 'ALL', termId = null, semester = null, divisionId = null, q = '', limit = null, offset = 0 } = {}
) {
  const deptId = await requireHodDept(hodUserId);
  const statusFilter = String(status || 'ALL').trim().toUpperCase();
  const params = [deptId];
  const conditions = ['sca.department_id = $1'];

  if (statusFilter === 'ACTION') {
    conditions.push(`sca.status IN ('SUBMITTED', 'RETURNED')`);
  } else if (['DRAFT', 'SUBMITTED', 'RETURNED', 'APPROVED'].includes(statusFilter)) {
    params.push(statusFilter);
    conditions.push(`sca.status = $${params.length}`);
  }
  if (termId) {
    params.push(Number(termId));
    conditions.push(`sca.term_id = $${params.length}`);
  }
  if (semester) {
    params.push(Number(semester));
    conditions.push(`s.semester = $${params.length}`);
  }
  if (divisionId) {
    params.push(Number(divisionId));
    conditions.push(`d.id = $${params.length}`);
  }
  const cleanQuery = String(q || '').trim();
  if (cleanQuery) {
    params.push(`%${cleanQuery}%`);
    const qParam = `$${params.length}`;
    conditions.push(`(
      s.code ILIKE ${qParam}
      OR s.name ILIKE ${qParam}
      OR d.name ILIKE ${qParam}
      OR p.name ILIKE ${qParam}
      OR EXISTS (
        SELECT 1
        FROM class_allocations ca_q
        JOIN users fu_q ON fu_q.id = ca_q.faculty_id
        WHERE ca_q.subject_id = sca.subject_id
          AND ca_q.division_id = sca.division_id
          AND (ca_q.term_id IS NULL OR ca_q.term_id = sca.term_id)
          AND ca_q.is_active = TRUE
          AND fu_q.name ILIKE ${qParam}
      )
    )`);
  }

  const effectiveLimit =
    limit !== null && limit !== undefined && Number.isFinite(Number(limit)) && Number(limit) > 0
      ? Math.min(100, Math.floor(Number(limit)))
      : null;
  const effectiveOffset =
    Number.isFinite(Number(offset)) && Number(offset) > 0 ? Math.floor(Number(offset)) : 0;

  const listParams = [...params];
  let paginationSql = '';
  if (effectiveLimit !== null) {
    listParams.push(effectiveLimit);
    paginationSql += ` LIMIT $${listParams.length}`;
    if (effectiveOffset > 0) {
      listParams.push(effectiveOffset);
      paginationSql += ` OFFSET $${listParams.length}`;
    }
  } else if (effectiveOffset > 0) {
    listParams.push(effectiveOffset);
    paginationSql += ` OFFSET $${listParams.length}`;
  }

  const orderBySql =
    statusFilter === 'APPROVED'
      ? `COALESCE(t.is_active, FALSE) DESC, sca.reviewed_at DESC NULLS LAST, s.semester ASC, s.code ASC, d.name ASC`
      : `CASE sca.status
           WHEN 'SUBMITTED' THEN 0
           WHEN 'RETURNED' THEN 1
           WHEN 'DRAFT' THEN 2
           ELSE 3
         END,
         COALESCE(t.is_active, FALSE) DESC,
         s.semester ASC, s.code ASC, d.name ASC`;

  const whereSql = conditions.join(' AND ');

  const [rowsRes, countRes, summaryRes, filtersRes] = await Promise.all([
    db.query(
      `SELECT sca.id, sca.department_id, sca.academic_year_id, sca.term_id,
              sca.subject_id, sca.division_id, sca.status, sca.return_reason,
              sca.submitted_at, sca.reviewed_at, sca.updated_at,
              s.code AS subject_code, s.name AS subject_name, s.semester,
              s.course_type, s.has_practical, s.ce_max, s.see_max, s.total_marks,
              s.admission_batch,
              p.code AS program_code, p.name AS program_name,
              d.name AS division_name,
              t.term_type, t.is_active AS term_is_active, ay.label AS academic_year_label,
              subu.name AS submitted_by_name,
              revu.name AS reviewed_by_name,
              (SELECT COUNT(*)::int
               FROM student_profiles sp
               JOIN users su ON su.id = sp.user_id
               WHERE sp.division_id = sca.division_id
                 AND su.is_active = TRUE
                 AND ${sqlBatchMatches('sp.admission_batch', 's.admission_batch')}
              ) AS student_count,
              COALESCE((
                SELECT JSON_AGG(DISTINCT JSONB_BUILD_OBJECT(
                  'id', ca.faculty_id,
                  'name', fu.name,
                  'shortCode', fp.short_code,
                  'role', ca.role,
                  'groupCode', tg.code
                ))
                FROM class_allocations ca
                JOIN users fu ON fu.id = ca.faculty_id
                LEFT JOIN faculty_profiles fp ON fp.user_id = fu.id
                LEFT JOIN teaching_groups tg ON tg.id = ca.teaching_group_id
                WHERE ca.subject_id = sca.subject_id
                  AND ca.division_id = sca.division_id
                  AND (ca.term_id IS NULL OR ca.term_id = sca.term_id)
                  AND ca.is_active = TRUE
              ), '[]'::json) AS faculty_list
       FROM subject_ce_approvals sca
       JOIN subjects s ON s.id = sca.subject_id
       JOIN divisions d ON d.id = sca.division_id
       JOIN programs p ON p.id = d.program_id
       JOIN academic_terms t ON t.id = sca.term_id
       LEFT JOIN academic_years ay ON ay.id = COALESCE(sca.academic_year_id, t.academic_year_id)
       LEFT JOIN users subu ON subu.id = sca.submitted_by
       LEFT JOIN users revu ON revu.id = sca.reviewed_by
       WHERE ${whereSql}
       ORDER BY ${orderBySql}${paginationSql}`,
      listParams
    ),
    db.query(
      `SELECT COUNT(*)::int AS total
       FROM subject_ce_approvals sca
       JOIN subjects s ON s.id = sca.subject_id
       JOIN divisions d ON d.id = sca.division_id
       JOIN programs p ON p.id = d.program_id
       WHERE ${whereSql}`,
      params
    ),
    db.query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE status = 'SUBMITTED')::int AS submitted,
         COUNT(*) FILTER (WHERE status = 'RETURNED')::int AS returned,
         COUNT(*) FILTER (WHERE status = 'APPROVED')::int AS approved,
         COUNT(*) FILTER (WHERE status = 'DRAFT')::int AS draft
       FROM subject_ce_approvals
       WHERE department_id = $1`,
      [deptId]
    ),
    db.query(
      `SELECT DISTINCT
              sca.term_id,
              t.term_type,
              t.is_active AS term_is_active,
              ay.label AS academic_year_label,
              s.semester,
              d.id AS division_id,
              d.name AS division_name,
              p.code AS program_code,
              p.name AS program_name
       FROM subject_ce_approvals sca
       JOIN subjects s ON s.id = sca.subject_id
       JOIN divisions d ON d.id = sca.division_id
       JOIN programs p ON p.id = d.program_id
       JOIN academic_terms t ON t.id = sca.term_id
       LEFT JOIN academic_years ay ON ay.id = COALESCE(sca.academic_year_id, t.academic_year_id)
       WHERE sca.department_id = $1`,
      [deptId]
    ),
  ]);

  const queue = rowsRes.rows.map((r) => ({
    id: r.id,
    approvalId: r.id,
    subjectId: r.subject_id,
    subjectCode: r.subject_code,
    subjectName: r.subject_name,
    semester: r.semester,
    courseType: r.course_type,
    hasPractical: Boolean(r.has_practical),
    ceMax: Number(r.ce_max),
    seeMax: Number(r.see_max),
    totalMarks: Number(r.total_marks),
    admissionBatch: r.admission_batch || null,
    programCode: r.program_code,
    programName: r.program_name,
    divisionId: r.division_id,
    divisionName: r.division_name,
    termId: r.term_id,
    termType: r.term_type,
    termLabel: r.term_type === 'ODD' ? 'Odd term' : 'Even term',
    termIsActive: Boolean(r.term_is_active),
    academicYearLabel: r.academic_year_label || null,
    status: r.status,
    returnReason: r.return_reason || null,
    submittedByName: r.submitted_by_name || null,
    submittedAt: r.submitted_at || null,
    reviewedByName: r.reviewed_by_name || null,
    reviewedAt: r.reviewed_at || null,
    updatedAt: r.updated_at || null,
    studentCount: Number(r.student_count || 0),
    faculty: Array.isArray(r.faculty_list) ? r.faculty_list : [],
  }));

  const termMap = new Map();
  const semesterSet = new Set();
  const divisionMap = new Map();
  for (const r of filtersRes?.rows || []) {
    if (r.term_id && !termMap.has(r.term_id)) {
      termMap.set(r.term_id, {
        id: r.term_id,
        termType: r.term_type,
        termLabel: r.term_type === 'ODD' ? 'Odd term' : 'Even term',
        isActive: Boolean(r.term_is_active),
        academicYearLabel: r.academic_year_label || null,
      });
    }
    if (r.semester) semesterSet.add(Number(r.semester));
    if (r.division_id && !divisionMap.has(r.division_id)) {
      divisionMap.set(r.division_id, {
        id: r.division_id,
        name: r.division_name,
        programCode: r.program_code,
        programName: r.program_name,
        semester: r.semester,
      });
    }
  }

  const totalFiltered = Number(countRes?.rows?.[0]?.total ?? queue.length);

  return {
    summary: summaryRes.rows[0] || { total: 0, submitted: 0, returned: 0, approved: 0, draft: 0 },
    filters: {
      terms: [...termMap.values()].sort(
        (a, b) => Number(b.isActive) - Number(a.isActive) || Number(b.id) - Number(a.id)
      ),
      semesters: [...semesterSet].sort((a, b) => a - b),
      divisions: [...divisionMap.values()].sort(
        (a, b) => Number(a.semester || 0) - Number(b.semester || 0) || String(a.name).localeCompare(String(b.name))
      ),
    },
    pagination: {
      total: totalFiltered,
      limit: effectiveLimit,
      offset: effectiveOffset,
      hasMore: effectiveLimit !== null ? effectiveOffset + queue.length < totalFiltered : false,
    },
    queue,
  };
}

async function loadScopedApprovalRow(client, deptId, approvalId, forUpdate = false) {
  const lockClause = forUpdate ? 'FOR UPDATE OF sca' : '';
  const res = await client.query(
    `SELECT sca.*,
            s.code AS subject_code, s.name AS subject_name, s.semester,
            s.credits, s.lecture_credits, s.practical_credits, s.lecture_hours, s.practical_hours,
            s.course_type, s.has_practical, s.ce_max, s.see_max, s.total_marks, s.admission_batch,
            d.name AS division_name,
            p.code AS program_code, p.name AS program_name,
            t.term_type, t.is_active AS term_is_active, ay.label AS academic_year_label,
            subu.name AS submitted_by_name,
            revu.name AS reviewed_by_name
     FROM subject_ce_approvals sca
     JOIN subjects s ON s.id = sca.subject_id
     JOIN divisions d ON d.id = sca.division_id
     JOIN programs p ON p.id = d.program_id
     JOIN academic_terms t ON t.id = sca.term_id
     LEFT JOIN academic_years ay ON ay.id = COALESCE(sca.academic_year_id, t.academic_year_id)
     LEFT JOIN users subu ON subu.id = sca.submitted_by
     LEFT JOIN users revu ON revu.id = sca.reviewed_by
     WHERE sca.id = $1
     ${lockClause}`,
    [approvalId]
  );

  if (res.rowCount === 0) {
    throw new AppError(404, 'APPROVAL_NOT_FOUND', 'Score approval record not found.');
  }
  const row = res.rows[0];
  if (Number(row.department_id) !== Number(deptId)) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You do not have permission to verify scores outside your department.'
    );
  }
  return row;
}

async function getApprovalDetail(hodUserId, approvalId) {
  const deptId = await requireHodDept(hodUserId);
  const row = await loadScopedApprovalRow(db, deptId, approvalId, false);

  const [{ profile, components, inputFields, students, allComplete }, reviewsRes, facultyRes] =
    await Promise.all([
      loadScopeStudentsAndEvaluations(db, row),
      db.query(
        `SELECT r.id, r.action, r.from_status, r.to_status, r.reason, r.created_at,
                u.name AS actor_name
         FROM ce_approval_reviews r
         JOIN users u ON u.id = r.actor_user_id
         WHERE r.approval_id = $1
         ORDER BY r.created_at DESC, r.id DESC`,
        [row.id]
      ),
      db.query(
        `SELECT ca.id AS allocation_id, ca.faculty_id, ca.role, ca.is_active,
                u.name AS faculty_name, fp.short_code, tg.code AS teaching_group_code
         FROM class_allocations ca
         JOIN users u ON u.id = ca.faculty_id
         LEFT JOIN faculty_profiles fp ON fp.user_id = u.id
         LEFT JOIN teaching_groups tg ON tg.id = ca.teaching_group_id
         WHERE ca.subject_id = $1
           AND ca.division_id = $2
           AND (ca.term_id IS NULL OR ca.term_id = $3)
         ORDER BY ca.is_active DESC, ca.role ASC, u.name ASC`,
        [row.subject_id, row.division_id, row.term_id]
      ),
    ]);

  return {
    approval: {
      id: row.id,
      subjectId: row.subject_id,
      subjectCode: row.subject_code,
      subjectName: row.subject_name,
      semester: row.semester,
      credits: Number(row.credits),
      courseType: row.course_type,
      hasPractical: Boolean(row.has_practical),
      ceMax: Number(row.ce_max),
      seeMax: Number(row.see_max),
      totalMarks: Number(row.total_marks),
      admissionBatch: row.admission_batch || null,
      programCode: row.program_code,
      programName: row.program_name,
      divisionId: row.division_id,
      divisionName: row.division_name,
      termId: row.term_id,
      termType: row.term_type,
      termLabel: row.term_type === 'ODD' ? 'Odd term' : 'Even term',
      academicYearLabel: row.academic_year_label || null,
      status: row.status,
      returnReason: row.return_reason || null,
      submittedByName: row.submitted_by_name || null,
      submittedAt: row.submitted_at || null,
      reviewedByName: row.reviewed_by_name || null,
      reviewedAt: row.reviewed_at || null,
      profileCode: profile.code,
      profileLabel: profile.label,
      components,
      inputFields,
      allComplete,
      faculty: facultyRes.rows.map((f) => ({
        allocationId: f.allocation_id,
        facultyId: f.faculty_id,
        name: f.faculty_name,
        shortCode: f.short_code || null,
        role: f.role || 'PRIMARY',
        isActive: f.is_active !== false,
        teachingGroupCode: f.teaching_group_code || null,
      })),
    },
    students,
    reviews: reviewsRes.rows.map((r) => ({
      id: r.id,
      action: r.action,
      fromStatus: r.from_status,
      toStatus: r.to_status,
      reason: r.reason || null,
      actorName: r.actor_name,
      createdAt: r.created_at,
    })),
  };
}

async function approveScores(hodUserId, approvalId, body = {}, ipAddress = null) {
  const deptId = await requireHodDept(hodUserId);
  const optionalReason =
    typeof body?.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 500) : null;

  let notifiedCount = 0;

  await db.withTransaction(async (client) => {
    const row = await loadScopedApprovalRow(client, deptId, approvalId, true);
    if (row.status !== 'SUBMITTED') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot approve a record with status "${row.status}". Only SUBMITTED records can be approved.`
      );
    }

    const { profile, inputFields, students, allComplete } = await loadScopeStudentsAndEvaluations(
      client,
      row
    );
    if (students.length === 0) {
      throw new AppError(400, 'NO_STUDENTS', 'No active students found in this division for approval.');
    }
    if (!allComplete) {
      throw new AppError(
        400,
        'INCOMPLETE_SCORE_RECORD',
        'Cannot approve while one or more students still have Pending CE components.'
      );
    }

    await client.query(
      `UPDATE subject_ce_approvals
       SET status = 'APPROVED',
           return_reason = NULL,
           reviewed_by = $2,
           reviewed_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`,
      [row.id, hodUserId]
    );

    await client.query(
      `UPDATE faculty_score_sheets fss
       SET status = 'APPROVED',
           ce_approval_id = $1,
           updated_at = NOW()
       FROM class_allocations ca
       WHERE fss.allocation_id = ca.id
         AND fss.subject_id = $2
         AND fss.division_id = $3
         AND (ca.term_id IS NULL OR ca.term_id = $4)`,
      [row.id, row.subject_id, row.division_id, row.term_id]
    );

    await client.query(
      `INSERT INTO ce_approval_reviews
         (approval_id, action, from_status, to_status, actor_user_id, reason)
       VALUES ($1, 'APPROVED', 'SUBMITTED', 'APPROVED', $2, $3)`,
      [row.id, hodUserId, optionalReason]
    );

    notifiedCount = await notifyMarksApproved(client, {
      actorUserId: hodUserId,
      approval: row,
      students,
      profileCode: profile.code,
      ceMax: Number(row.ce_max),
      fields: inputFields,
    });

    await recordAudit(client, {
      actorUserId: hodUserId,
      actorRole: 'HOD',
      action: 'SCORES_APPROVED',
      entityType: 'subject_ce_approval',
      entityId: row.id,
      details: {
        departmentId: deptId,
        subjectId: row.subject_id,
        subjectCode: row.subject_code,
        divisionId: row.division_id,
        divisionName: row.division_name,
        termId: row.term_id,
        studentCount: students.length,
        notifiedCount,
      },
      ipAddress,
    });
  });

  const detail = await getApprovalDetail(hodUserId, approvalId);
  return { ...detail, notifiedCount };
}

async function returnScores(hodUserId, approvalId, body = {}, ipAddress = null) {
  const deptId = await requireHodDept(hodUserId);
  const reason = String(body?.reason || '').trim().slice(0, 1000);
  if (!reason) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'A non-empty reason is required when returning CE marks to faculty.',
      { field: 'reason' }
    );
  }

  await db.withTransaction(async (client) => {
    const row = await loadScopedApprovalRow(client, deptId, approvalId, true);
    if (row.status !== 'SUBMITTED') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot return a record with status "${row.status}". Only SUBMITTED records can be returned.`
      );
    }

    await client.query(
      `UPDATE subject_ce_approvals
       SET status = 'RETURNED',
           return_reason = $2,
           reviewed_by = $3,
           reviewed_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`,
      [row.id, reason, hodUserId]
    );

    await client.query(
      `UPDATE faculty_score_sheets fss
       SET status = 'RETURNED',
           ce_approval_id = $1,
           edit_count = edit_count + 1,
           updated_at = NOW()
       FROM class_allocations ca
       WHERE fss.allocation_id = ca.id
         AND fss.subject_id = $2
         AND fss.division_id = $3
         AND (ca.term_id IS NULL OR ca.term_id = $4)`,
      [row.id, row.subject_id, row.division_id, row.term_id]
    );

    await client.query(
      `INSERT INTO ce_approval_reviews
         (approval_id, action, from_status, to_status, actor_user_id, reason)
       VALUES ($1, 'RETURNED', 'SUBMITTED', 'RETURNED', $2, $3)`,
      [row.id, hodUserId, reason]
    );

    await recordAudit(client, {
      actorUserId: hodUserId,
      actorRole: 'HOD',
      action: 'SCORES_RETURNED',
      entityType: 'subject_ce_approval',
      entityId: row.id,
      details: {
        departmentId: deptId,
        subjectId: row.subject_id,
        subjectCode: row.subject_code,
        divisionId: row.division_id,
        divisionName: row.division_name,
        termId: row.term_id,
        reason,
      },
      ipAddress,
    });
  });

  return getApprovalDetail(hodUserId, approvalId);
}

module.exports = {
  approveScores,
  getApprovalDetail,
  listApprovalQueue,
  returnScores,
};
