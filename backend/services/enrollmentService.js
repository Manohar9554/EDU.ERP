const db = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { recordAudit } = require('../utils/audit');
const { matchesBatch, normalizeBatch } = require('../utils/batchScope');
const academicTermService = require('./academicTermService');

function formatEnrollmentRow(row) {
  return {
    id: row.id,
    studentProfileId: row.student_profile_id,
    rollNumber: row.roll_number,
    studentName: row.student_name,
    email: row.email,
    programId: row.program_id,
    programCode: row.program_code,
    programName: row.program_name,
    departmentId: row.department_id,
    academicYearId: row.academic_year_id,
    academicYearLabel: row.academic_year_label || null,
    termId: row.term_id || null,
    termType: row.term_type || null,
    semester: Number(row.semester),
    divisionId: row.division_id,
    divisionName: row.division_name || null,
    divisionBatch: row.division_admission_batch || null,
    teachingGroupId: row.teaching_group_id || null,
    teachingGroupCode: row.teaching_group_code || null,
    admissionBatch: normalizeBatch(row.admission_batch),
    enrollmentStatus: row.enrollment_status,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    createdAt: row.created_at,
  };
}

async function listEnrollments({
  departmentId = null,
  programId = null,
  academicYearId = null,
  semester = null,
  divisionId = null,
  status = 'ACTIVE',
} = {}) {
  const conditions = [];
  const params = [];

  if (departmentId) {
    params.push(departmentId);
    conditions.push(`p.department_id = $${params.length}`);
  }
  if (programId) {
    params.push(programId);
    conditions.push(`se.program_id = $${params.length}`);
  }
  if (academicYearId) {
    params.push(academicYearId);
    conditions.push(`se.academic_year_id = $${params.length}`);
  }
  if (semester) {
    params.push(semester);
    conditions.push(`se.semester = $${params.length}`);
  }
  if (divisionId) {
    params.push(divisionId);
    conditions.push(`se.division_id = $${params.length}`);
  }
  if (status && status !== 'ALL') {
    params.push(String(status).toUpperCase());
    conditions.push(`se.enrollment_status = $${params.length}`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const res = await db.query(
    `SELECT se.*,
            sp.roll_number,
            u.name AS student_name,
            u.email,
            p.code AS program_code,
            p.name AS program_name,
            p.department_id,
            ay.label AS academic_year_label,
            t.term_type,
            d.name AS division_name,
            d.admission_batch AS division_admission_batch,
            tg.code AS teaching_group_code
     FROM student_enrollments se
     JOIN student_profiles sp ON sp.id = se.student_profile_id
     JOIN users u ON u.id = sp.user_id
     JOIN programs p ON p.id = se.program_id
     LEFT JOIN academic_years ay ON ay.id = se.academic_year_id
     LEFT JOIN academic_terms t ON t.id = se.term_id
     LEFT JOIN divisions d ON d.id = se.division_id
     LEFT JOIN teaching_groups tg ON tg.id = se.teaching_group_id
     ${where}
     ORDER BY se.semester ASC, sp.roll_number ASC, se.id DESC`,
    params
  );

  return res.rows.map(formatEnrollmentRow);
}

async function getStudentEnrollmentHistory(studentProfileId, { departmentId = null } = {}) {
  const stuRes = await db.query(
    `SELECT sp.id, sp.roll_number, sp.program_id, sp.semester, sp.division_id,
            sp.teaching_group_id, sp.admission_batch,
            u.name AS student_name, u.email,
            p.code AS program_code, p.name AS program_name, p.department_id, p.total_semesters,
            d.name AS division_name, tg.code AS teaching_group_code
     FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     JOIN programs p ON p.id = sp.program_id
     LEFT JOIN divisions d ON d.id = sp.division_id
     LEFT JOIN teaching_groups tg ON tg.id = sp.teaching_group_id
     WHERE sp.id = $1`,
    [studentProfileId]
  );

  const student = stuRes.rows[0];
  if (!student) {
    throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student profile not found.');
  }
  if (departmentId && Number(student.department_id) !== Number(departmentId)) {
    throw new AppError(403, 'FORBIDDEN', 'Student belongs to another department.');
  }

  const [enrollRes, histRes] = await Promise.all([
    db.query(
      `SELECT se.*,
              sp.roll_number,
              u.name AS student_name,
              u.email,
              p.code AS program_code,
              p.name AS program_name,
              p.department_id,
              ay.label AS academic_year_label,
              t.term_type,
              d.name AS division_name,
              d.admission_batch AS division_admission_batch,
              tg.code AS teaching_group_code
       FROM student_enrollments se
       JOIN student_profiles sp ON sp.id = se.student_profile_id
       JOIN users u ON u.id = sp.user_id
       JOIN programs p ON p.id = se.program_id
       LEFT JOIN academic_years ay ON ay.id = se.academic_year_id
       LEFT JOIN academic_terms t ON t.id = se.term_id
       LEFT JOIN divisions d ON d.id = se.division_id
       LEFT JOIN teaching_groups tg ON tg.id = se.teaching_group_id
       WHERE se.student_profile_id = $1
       ORDER BY se.created_at DESC, se.id DESC`,
      [studentProfileId]
    ),
    db.query(
      `SELECT ph.*,
              fay.label AS from_academic_year_label,
              tay.label AS to_academic_year_label,
              fd.name AS from_division_name,
              td.name AS to_division_name,
              ftg.code AS from_teaching_group_code,
              ttg.code AS to_teaching_group_code,
              au.name AS approved_by_name
       FROM promotion_history ph
       LEFT JOIN academic_years fay ON fay.id = ph.from_academic_year_id
       LEFT JOIN academic_years tay ON tay.id = ph.to_academic_year_id
       LEFT JOIN divisions fd ON fd.id = ph.from_division_id
       LEFT JOIN divisions td ON td.id = ph.to_division_id
       LEFT JOIN teaching_groups ftg ON ftg.id = ph.from_teaching_group_id
       LEFT JOIN teaching_groups ttg ON ttg.id = ph.to_teaching_group_id
       LEFT JOIN users au ON au.id = ph.approved_by
       WHERE ph.student_profile_id = $1
       ORDER BY ph.approved_at DESC, ph.id DESC`,
      [studentProfileId]
    ),
  ]);

  return {
    student: {
      id: student.id,
      rollNumber: student.roll_number,
      name: student.student_name,
      email: student.email,
      programCode: student.program_code,
      programName: student.program_name,
      semester: student.semester,
      divisionName: student.division_name,
      teachingGroupCode: student.teaching_group_code,
      admissionBatch: normalizeBatch(student.admission_batch),
    },
    enrollments: enrollRes.rows.map(formatEnrollmentRow),
    promotionHistory: histRes.rows.map((h) => ({
      id: h.id,
      actionType: h.action_type,
      fromAcademicYearLabel: h.from_academic_year_label || null,
      toAcademicYearLabel: h.to_academic_year_label || null,
      fromSemester: h.from_semester,
      toSemester: h.to_semester,
      fromDivisionName: h.from_division_name || null,
      toDivisionName: h.to_division_name || null,
      fromTeachingGroupCode: h.from_teaching_group_code || null,
      toTeachingGroupCode: h.to_teaching_group_code || null,
      reason: h.reason || '',
      approvedByName: h.approved_by_name || 'System',
      approvedAt: h.approved_at,
    })),
  };
}

async function resolveTargetDivisionAndTerm(client, {
  departmentId = null,
  targetDivisionId,
  targetAcademicYearId = null,
  targetTeachingGroupId = null,
}) {
  const divRes = await client.query(
    `SELECT d.id, d.program_id, d.academic_year_id, d.semester, d.name, d.admission_batch,
            p.code AS program_code, p.name AS program_name, p.department_id, p.total_semesters
     FROM divisions d
     JOIN programs p ON p.id = d.program_id
     WHERE d.id = $1`,
    [targetDivisionId]
  );
  const division = divRes.rows[0];
  if (!division) {
    throw new AppError(404, 'DIVISION_NOT_FOUND', 'Target division not found.');
  }
  if (departmentId && Number(division.department_id) !== Number(departmentId)) {
    throw new AppError(403, 'FORBIDDEN', 'Target division belongs to another department.');
  }

  let teachingGroup = null;
  if (targetTeachingGroupId) {
    const tgRes = await client.query(
      'SELECT id, code, division_id FROM teaching_groups WHERE id = $1 AND division_id = $2',
      [targetTeachingGroupId, division.id]
    );
    teachingGroup = tgRes.rows[0];
    if (!teachingGroup) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Target teaching group does not belong to target division.');
    }
  }

  let academicYearId = targetAcademicYearId || division.academic_year_id || null;
  if (!academicYearId) {
    const ayRes = await client.query('SELECT id FROM academic_years ORDER BY is_active DESC, label DESC LIMIT 1');
    academicYearId = ayRes.rows[0]?.id || null;
  }

  let academicYearLabel = null;
  if (academicYearId) {
    const ayRowRes = await client.query('SELECT id, label FROM academic_years WHERE id = $1', [academicYearId]);
    if (!ayRowRes.rows[0]) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Target academic year not found.');
    }
    academicYearLabel = ayRowRes.rows[0].label;
  }

  const term = academicYearId
    ? await academicTermService.resolveTermForSemester(client, {
        semester: division.semester,
        academicYearId,
      })
    : null;

  return { division, teachingGroup, academicYearId, academicYearLabel, term };
}

async function buildPromotionEvaluations(client, {
  departmentId = null,
  studentIds = [],
  targetDivisionId,
  targetAcademicYearId = null,
  targetTeachingGroupId = null,
}) {
  const uniqueIds = Array.from(new Set((studentIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0)));
  if (uniqueIds.length === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Select at least one student to preview or promote.');
  }

  const target = await resolveTargetDivisionAndTerm(client, {
    departmentId,
    targetDivisionId,
    targetAcademicYearId,
    targetTeachingGroupId,
  });

  const stuRes = await client.query(
    `SELECT sp.id AS student_profile_id, sp.roll_number, sp.program_id, sp.semester AS profile_semester,
            sp.division_id AS profile_division_id, sp.teaching_group_id AS profile_tg_id,
            sp.admission_batch,
            u.name AS student_name, u.is_active,
            p.code AS program_code, p.department_id,
            se.id AS active_enrollment_id, se.academic_year_id AS active_ay_id,
            se.semester AS active_semester, se.division_id AS active_division_id,
            se.teaching_group_id AS active_tg_id,
            fd.name AS current_division_name,
            fay.label AS current_ay_label
     FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     JOIN programs p ON p.id = sp.program_id
     LEFT JOIN student_enrollments se
       ON se.student_profile_id = sp.id AND se.program_id = sp.program_id AND se.enrollment_status = 'ACTIVE'
     LEFT JOIN divisions fd ON fd.id = COALESCE(se.division_id, sp.division_id)
     LEFT JOIN academic_years fay ON fay.id = se.academic_year_id
     WHERE sp.id = ANY($1::int[])
     ORDER BY sp.roll_number ASC`,
    [uniqueIds]
  );

  const byId = new Map(stuRes.rows.map((r) => [Number(r.student_profile_id), r]));
  const items = [];

  for (const sid of uniqueIds) {
    const row = byId.get(sid);
    if (!row) {
      items.push({
        studentProfileId: sid,
        rollNumber: `#${sid}`,
        studentName: 'Unknown student',
        eligible: false,
        reason: 'Student profile not found.',
      });
      continue;
    }

    const curSem = Number(row.active_semester ?? row.profile_semester);
    const curDivId = row.active_division_id ?? row.profile_division_id;
    const curAyId = row.active_ay_id ?? null;
    const targetSem = Number(target.division.semester);

    const reasons = [];
    if (!row.is_active) reasons.push('Student account is inactive.');
    if (departmentId && Number(row.department_id) !== Number(departmentId)) {
      reasons.push('Student belongs to another department.');
    }
    if (Number(row.program_id) !== Number(target.division.program_id)) {
      reasons.push(`Program mismatch (${row.program_code} vs ${target.division.program_code}).`);
    }
    if (targetSem < curSem) {
      reasons.push(`Cannot promote backwards from Sem ${curSem} to Sem ${targetSem}.`);
    }
    if (
      targetSem === curSem &&
      Number(curDivId) === Number(target.division.id) &&
      Number(curAyId || 0) === Number(target.academicYearId || 0) &&
      Number(row.active_tg_id ?? row.profile_tg_id ?? 0) === Number(target.teachingGroup?.id || 0)
    ) {
      reasons.push('Already actively enrolled in this exact semester, year, division, and teaching group.');
    }
    if (!matchesBatch(row.admission_batch, target.division.admission_batch)) {
      reasons.push(
        `Admission batch mismatch (student ${row.admission_batch} vs division ${target.division.admission_batch}).`
      );
    }
    if (targetSem > Number(target.division.total_semesters || 12)) {
      reasons.push(`Semester ${targetSem} exceeds program maximum.`);
    }

    items.push({
      studentProfileId: row.student_profile_id,
      rollNumber: row.roll_number,
      studentName: row.student_name,
      admissionBatch: normalizeBatch(row.admission_batch),
      activeEnrollmentId: row.active_enrollment_id || null,
      currentAcademicYearId: curAyId,
      currentAcademicYearLabel: row.current_ay_label || null,
      currentSemester: curSem,
      currentDivisionId: curDivId,
      currentDivisionName: row.current_division_name || null,
      currentTeachingGroupId: row.active_tg_id ?? row.profile_tg_id ?? null,
      eligible: reasons.length === 0,
      reason: reasons.join(' '),
      transitionKind: targetSem > curSem ? 'PROMOTION' : 'DIVISION_REASSIGN',
    });
  }

  const eligibleCount = items.filter((i) => i.eligible).length;
  return {
    target: {
      divisionId: target.division.id,
      divisionName: target.division.name,
      programId: target.division.program_id,
      programCode: target.division.program_code,
      semester: Number(target.division.semester),
      admissionBatch: normalizeBatch(target.division.admission_batch),
      academicYearId: target.academicYearId,
      academicYearLabel: target.academicYearLabel,
      termId: target.term?.id || null,
      termType: target.term?.termType || null,
      teachingGroupId: target.teachingGroup?.id || null,
      teachingGroupCode: target.teachingGroup?.code || null,
    },
    items,
    eligibleCount,
    ineligibleCount: items.length - eligibleCount,
  };
}

async function previewPromotion(params) {
  return db.withTransaction(async (client) => buildPromotionEvaluations(client, params));
}

async function promoteStudents({
  actor,
  departmentId = null,
  studentIds = [],
  targetAcademicYearId = null,
  targetDivisionId,
  targetTeachingGroupId = null,
  reason = '',
}) {
  return db.withTransaction(async (client) => {
    const evalResult = await buildPromotionEvaluations(client, {
      departmentId,
      studentIds,
      targetDivisionId,
      targetAcademicYearId,
      targetTeachingGroupId,
    });

    const invalid = evalResult.items.filter((i) => !i.eligible);
    if (invalid.length > 0) {
      throw new AppError(
        400,
        'PROMOTION_VALIDATION_FAILED',
        `${invalid[0].rollNumber}: ${invalid[0].reason}`,
        { invalid }
      );
    }

    const updatedStudents = [];
    for (const item of evalResult.items) {
      if (item.activeEnrollmentId) {
        await client.query(
          `UPDATE student_enrollments
           SET enrollment_status = $1, effective_to = CURRENT_DATE, updated_at = NOW()
           WHERE id = $2`,
          [item.transitionKind === 'PROMOTION' ? 'PROMOTED' : 'REASSIGNED', item.activeEnrollmentId]
        );
      }

      const nextEnrRes = await client.query(
        `INSERT INTO student_enrollments (
           student_profile_id, academic_year_id, term_id, program_id, semester,
           division_id, teaching_group_id, admission_batch, enrollment_status,
           effective_from, created_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ACTIVE', CURRENT_DATE, $9)
         RETURNING id`,
        [
          item.studentProfileId,
          evalResult.target.academicYearId,
          evalResult.target.termId,
          evalResult.target.programId,
          evalResult.target.semester,
          evalResult.target.divisionId,
          evalResult.target.teachingGroupId,
          item.admissionBatch,
          actor.id,
        ]
      );
      const nextEnrollmentId = nextEnrRes.rows[0].id;

      await client.query(
        `INSERT INTO promotion_history (
           student_profile_id, from_enrollment_id, to_enrollment_id, action_type,
           from_academic_year_id, to_academic_year_id, from_semester, to_semester,
           from_division_id, to_division_id, from_teaching_group_id, to_teaching_group_id,
           reason, approved_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          item.studentProfileId,
          item.activeEnrollmentId,
          nextEnrollmentId,
          item.transitionKind,
          item.currentAcademicYearId,
          evalResult.target.academicYearId,
          item.currentSemester,
          evalResult.target.semester,
          item.currentDivisionId,
          evalResult.target.divisionId,
          item.currentTeachingGroupId,
          evalResult.target.teachingGroupId,
          String(reason || '').trim() || `Transitioned to ${evalResult.target.divisionName}`,
          actor.id,
        ]
      );

      await client.query(
        `UPDATE student_profiles
         SET semester = $1, division_id = $2, teaching_group_id = $3, updated_at = NOW()
         WHERE id = $4`,
        [
          evalResult.target.semester,
          evalResult.target.divisionId,
          evalResult.target.teachingGroupId,
          item.studentProfileId,
        ]
      );

      updatedStudents.push({
        studentProfileId: item.studentProfileId,
        rollNumber: item.rollNumber,
        newEnrollmentId: nextEnrollmentId,
        transitionKind: item.transitionKind,
      });
    }

    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'STUDENT_PROMOTION_EXECUTED',
      entityType: 'student_enrollments',
      entityId: String(evalResult.target.divisionId),
      details: {
        count: updatedStudents.length,
        targetDivisionId: evalResult.target.divisionId,
        targetSemester: evalResult.target.semester,
        targetAcademicYearId: evalResult.target.academicYearId,
        studentProfileIds: updatedStudents.map((s) => s.studentProfileId),
        reason: String(reason || '').trim(),
      },
      ipAddress: actor.ipAddress,
    });

    return {
      promotedCount: updatedStudents.length,
      target: evalResult.target,
      students: updatedStudents,
    };
  });
}

async function reassignDivision({
  actor,
  departmentId = null,
  studentProfileId,
  targetDivisionId,
  targetTeachingGroupId = null,
  reason = '',
}) {
  return db.withTransaction(async (client) => {
    const curRes = await client.query(
      `SELECT sp.id AS student_profile_id, sp.semester, sp.division_id, sp.teaching_group_id
       FROM student_profiles sp
       WHERE sp.id = $1`,
      [studentProfileId]
    );
    const cur = curRes.rows[0];
    if (!cur) {
      throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student profile not found.');
    }

    const evalResult = await buildPromotionEvaluations(client, {
      departmentId,
      studentIds: [studentProfileId],
      targetDivisionId,
      targetTeachingGroupId,
    });
    const item = evalResult.items[0];
    if (evalResult.target.semester !== item.currentSemester) {
      throw new AppError(
        400,
        'SEMESTER_MISMATCH',
        `Division reassignment stays within Semester ${item.currentSemester}. Use Promotion to move to Semester ${evalResult.target.semester}.`
      );
    }
    if (
      Number(item.currentDivisionId) === Number(evalResult.target.divisionId) &&
      Number(item.currentTeachingGroupId || 0) === Number(evalResult.target.teachingGroupId || 0)
    ) {
      throw new AppError(400, 'NO_CHANGE', 'Student is already assigned to this division and teaching group.');
    }
    if (!item.eligible && !String(item.reason || '').includes('Already actively enrolled')) {
      throw new AppError(400, 'REASSIGN_VALIDATION_FAILED', item.reason);
    }

    if (item.activeEnrollmentId) {
      await client.query(
        `UPDATE student_enrollments
         SET enrollment_status = 'REASSIGNED', effective_to = CURRENT_DATE, updated_at = NOW()
         WHERE id = $1`,
        [item.activeEnrollmentId]
      );
    }

    const nextEnrRes = await client.query(
      `INSERT INTO student_enrollments (
         student_profile_id, academic_year_id, term_id, program_id, semester,
         division_id, teaching_group_id, admission_batch, enrollment_status,
         effective_from, created_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ACTIVE', CURRENT_DATE, $9)
       RETURNING id`,
      [
        item.studentProfileId,
        item.currentAcademicYearId || evalResult.target.academicYearId,
        evalResult.target.termId,
        evalResult.target.programId,
        item.currentSemester,
        evalResult.target.divisionId,
        evalResult.target.teachingGroupId,
        item.admissionBatch,
        actor.id,
      ]
    );
    const nextEnrollmentId = nextEnrRes.rows[0].id;

    await client.query(
      `INSERT INTO promotion_history (
         student_profile_id, from_enrollment_id, to_enrollment_id, action_type,
         from_academic_year_id, to_academic_year_id, from_semester, to_semester,
         from_division_id, to_division_id, from_teaching_group_id, to_teaching_group_id,
         reason, approved_by
       )
       VALUES ($1, $2, $3, 'DIVISION_REASSIGN', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        item.studentProfileId,
        item.activeEnrollmentId,
        nextEnrollmentId,
        item.currentAcademicYearId,
        item.currentAcademicYearId || evalResult.target.academicYearId,
        item.currentSemester,
        item.currentSemester,
        item.currentDivisionId,
        evalResult.target.divisionId,
        item.currentTeachingGroupId,
        evalResult.target.teachingGroupId,
        String(reason || '').trim() || `Division reassigned to ${evalResult.target.divisionName}`,
        actor.id,
      ]
    );

    await client.query(
      `UPDATE student_profiles
       SET division_id = $1, teaching_group_id = $2, updated_at = NOW()
       WHERE id = $3`,
      [evalResult.target.divisionId, evalResult.target.teachingGroupId, item.studentProfileId]
    );

    await recordAudit(client, {
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'STUDENT_DIVISION_REASSIGNED',
      entityType: 'student_enrollments',
      entityId: String(nextEnrollmentId),
      details: {
        studentProfileId: item.studentProfileId,
        fromDivisionId: item.currentDivisionId,
        toDivisionId: evalResult.target.divisionId,
        toTeachingGroupId: evalResult.target.teachingGroupId,
        reason: String(reason || '').trim(),
      },
      ipAddress: actor.ipAddress,
    });

    return {
      studentProfileId: item.studentProfileId,
      enrollmentId: nextEnrollmentId,
      divisionId: evalResult.target.divisionId,
      teachingGroupId: evalResult.target.teachingGroupId,
    };
  });
}

module.exports = {
  listEnrollments,
  getStudentEnrollmentHistory,
  previewPromotion,
  promoteStudents,
  reassignDivision,
};
