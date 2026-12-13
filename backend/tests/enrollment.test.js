const assert = require('node:assert/strict');
const test = require('node:test');
const db = require('../config/db');
const {
  getStudentEnrollmentHistory,
  previewPromotion,
  promoteStudents,
  reassignDivision,
} = require('../services/enrollmentService');

function buildEnrollmentTestDb(initial) {
  const state = structuredClone(initial);
  let nextEnrId = 100;
  let nextHistId = 200;

  async function runQuery(sql, params = []) {
    if (sql.includes('FROM divisions d') && sql.includes('WHERE d.id = $1')) {
      const div = state.divisions.find((d) => d.id === Number(params[0]));
      return { rowCount: div ? 1 : 0, rows: div ? [div] : [] };
    }
    if (sql.includes('FROM teaching_groups WHERE id = $1 AND division_id = $2')) {
      const tg = state.teachingGroups.find(
        (t) => t.id === Number(params[0]) && t.division_id === Number(params[1])
      );
      return { rowCount: tg ? 1 : 0, rows: tg ? [tg] : [] };
    }
    if (sql.includes('SELECT id, label FROM academic_years WHERE id = $1')) {
      const ay = state.academicYears.find((y) => y.id === Number(params[0]));
      return { rowCount: ay ? 1 : 0, rows: ay ? [ay] : [] };
    }
    if (sql.includes('FROM academic_terms t')) {
      const termType = params[0];
      const ayId = params[1];
      const t = state.terms.find((x) => x.term_type === termType && x.academic_year_id === Number(ayId));
      return { rowCount: t ? 1 : 0, rows: t ? [t] : [] };
    }
    if (sql.includes('FROM student_profiles sp') && sql.includes('WHERE sp.id = ANY($1::int[])')) {
      const ids = new Set((params[0] || []).map(Number));
      const rows = state.students
        .filter((s) => ids.has(s.student_profile_id))
        .map((s) => {
          const active = state.enrollments.find(
            (e) =>
              e.student_profile_id === s.student_profile_id &&
              e.program_id === s.program_id &&
              e.enrollment_status === 'ACTIVE'
          );
          const curDiv = state.divisions.find((d) => d.id === (active?.division_id ?? s.division_id));
          const curAy = state.academicYears.find((y) => y.id === active?.academic_year_id);
          return {
            ...s,
            profile_semester: s.semester,
            profile_division_id: s.division_id,
            profile_tg_id: s.teaching_group_id,
            active_enrollment_id: active?.id || null,
            active_ay_id: active?.academic_year_id || null,
            active_semester: active?.semester ?? s.semester,
            active_division_id: active?.division_id ?? s.division_id,
            active_tg_id: active?.teaching_group_id ?? s.teaching_group_id,
            current_division_name: curDiv?.name || null,
            current_ay_label: curAy?.label || null,
          };
        });
      return { rowCount: rows.length, rows };
    }
    if (sql.includes('FROM student_profiles sp') && sql.includes('WHERE sp.id = $1')) {
      const s = state.students.find((x) => x.student_profile_id === Number(params[0]));
      return {
        rowCount: s ? 1 : 0,
        rows: s ? [{ ...s, id: s.student_profile_id }] : [],
      };
    }
    if (sql.includes('UPDATE student_enrollments')) {
      const isHardcodedReassigned = sql.includes("enrollment_status = 'REASSIGNED'");
      const targetId = isHardcodedReassigned ? Number(params[0]) : Number(params[1]);
      const nextStatus = isHardcodedReassigned ? 'REASSIGNED' : params[0];
      const enr = state.enrollments.find((e) => e.id === targetId);
      if (enr) {
        enr.enrollment_status = nextStatus;
        enr.effective_to = '2026-12-13';
      }
      return { rowCount: enr ? 1 : 0, rows: [] };
    }
    if (sql.includes('INSERT INTO student_enrollments')) {
      const row = {
        id: ++nextEnrId,
        student_profile_id: params[0],
        academic_year_id: params[1],
        term_id: params[2],
        program_id: params[3],
        semester: params[4],
        division_id: params[5],
        teaching_group_id: params[6],
        admission_batch: params[7],
        enrollment_status: 'ACTIVE',
      };
      state.enrollments.push(row);
      return { rowCount: 1, rows: [{ id: row.id }] };
    }
    if (sql.includes('INSERT INTO promotion_history')) {
      const isHardcodedReassign = sql.includes("'DIVISION_REASSIGN'");
      state.history.push({
        id: ++nextHistId,
        student_profile_id: params[0],
        from_enrollment_id: params[1],
        to_enrollment_id: params[2],
        action_type: isHardcodedReassign ? 'DIVISION_REASSIGN' : params[3],
        from_semester: isHardcodedReassign ? params[5] : params[6],
        to_semester: isHardcodedReassign ? params[6] : params[7],
        from_division_id: isHardcodedReassign ? params[7] : params[8],
        to_division_id: isHardcodedReassign ? params[8] : params[9],
        reason: isHardcodedReassign ? params[11] : params[12],
        approved_by: isHardcodedReassign ? params[12] : params[13],
      });
      return { rowCount: 1, rows: [{ id: nextHistId }] };
    }
    if (sql.includes('UPDATE student_profiles')) {
      if (params.length === 4) {
        const s = state.students.find((x) => x.student_profile_id === Number(params[3]));
        if (s) {
          s.semester = params[0];
          s.division_id = params[1];
          s.teaching_group_id = params[2];
        }
      } else {
        const s = state.students.find((x) => x.student_profile_id === Number(params[2]));
        if (s) {
          s.division_id = params[0];
          s.teaching_group_id = params[1];
        }
      }
      return { rowCount: 1, rows: [] };
    }
    if (sql.includes('INSERT INTO audit_logs')) {
      state.audits.push({
        actorUserId: params[0],
        action: params[2],
        entityType: params[3],
        details: params[5],
      });
      return { rowCount: 1, rows: [] };
    }
    return { rowCount: 0, rows: [] };
  }

  return { state, runQuery };
}

test('previewPromotion validates eligibility, batch matching, backward semester block, and transition kinds', async () => {
  const originalWithTx = db.withTransaction;
  const { runQuery } = buildEnrollmentTestDb({
    academicYears: [
      { id: 1, label: '2025-26' },
      { id: 2, label: '2026-27' },
    ],
    terms: [
      { id: 1, academic_year_id: 1, term_type: 'ODD', academic_year_label: '2025-26' },
      { id: 2, academic_year_id: 1, term_type: 'EVEN', academic_year_label: '2025-26' },
      { id: 3, academic_year_id: 2, term_type: 'ODD', academic_year_label: '2026-27' },
      { id: 4, academic_year_id: 2, term_type: 'EVEN', academic_year_label: '2026-27' },
    ],
    divisions: [
      { id: 2, program_id: 1, program_code: 'BCA', department_id: 1, total_semesters: 6, academic_year_id: 1, semester: 1, name: 'I-A (GEN)', admission_batch: '2025-26' },
      { id: 56, program_id: 1, program_code: 'BCA', department_id: 1, total_semesters: 6, academic_year_id: 1, semester: 2, name: 'II-A', admission_batch: '2025-26' },
      { id: 9, program_id: 1, program_code: 'BCA', department_id: 1, total_semesters: 6, academic_year_id: 1, semester: 2, name: 'II-B', admission_batch: '2024-25' },
    ],
    teachingGroups: [],
    students: [
      {
        student_profile_id: 1,
        roll_number: '25032211001',
        student_name: 'Student One',
        program_id: 1,
        program_code: 'BCA',
        department_id: 1,
        semester: 1,
        division_id: 2,
        teaching_group_id: null,
        admission_batch: '2025-26',
        is_active: true,
      },
    ],
    enrollments: [
      {
        id: 10,
        student_profile_id: 1,
        academic_year_id: 1,
        term_id: 1,
        program_id: 1,
        semester: 1,
        division_id: 2,
        teaching_group_id: null,
        admission_batch: '2025-26',
        enrollment_status: 'ACTIVE',
      },
    ],
    history: [],
    audits: [],
  });

  db.withTransaction = async (fn) => fn({ query: runQuery });
  try {
    const okPreview = await previewPromotion({
      studentIds: [1],
      targetDivisionId: 56,
      targetAcademicYearId: 1,
    });
    assert.equal(okPreview.eligibleCount, 1);
    assert.equal(okPreview.items[0].transitionKind, 'PROMOTION');

    const batchBad = await previewPromotion({
      studentIds: [1],
      targetDivisionId: 9,
      targetAcademicYearId: 1,
    });
    assert.equal(batchBad.eligibleCount, 0);
    assert.match(batchBad.items[0].reason, /Admission batch mismatch/);

    const sameBad = await previewPromotion({
      studentIds: [1],
      targetDivisionId: 2,
      targetAcademicYearId: 1,
    });
    assert.equal(sameBad.eligibleCount, 0);
    assert.match(sameBad.items[0].reason, /Already actively enrolled/);
  } finally {
    db.withTransaction = originalWithTx;
  }
});

test('promoteStudents preserves previous enrollment history and updates student_profiles without duplication', async () => {
  const originalWithTx = db.withTransaction;
  const { state, runQuery } = buildEnrollmentTestDb({
    academicYears: [{ id: 1, label: '2025-26' }],
    terms: [
      { id: 1, academic_year_id: 1, term_type: 'ODD', academic_year_label: '2025-26' },
      { id: 2, academic_year_id: 1, term_type: 'EVEN', academic_year_label: '2025-26' },
    ],
    divisions: [
      { id: 2, program_id: 1, program_code: 'BCA', department_id: 1, total_semesters: 6, academic_year_id: 1, semester: 1, name: 'I-A (GEN)', admission_batch: '2025-26' },
      { id: 56, program_id: 1, program_code: 'BCA', department_id: 1, total_semesters: 6, academic_year_id: 1, semester: 2, name: 'II-A', admission_batch: '2025-26' },
    ],
    teachingGroups: [],
    students: [
      {
        student_profile_id: 1,
        roll_number: '25032211001',
        student_name: 'Student One',
        program_id: 1,
        program_code: 'BCA',
        department_id: 1,
        semester: 1,
        division_id: 2,
        teaching_group_id: null,
        admission_batch: '2025-26',
        is_active: true,
      },
    ],
    enrollments: [
      {
        id: 10,
        student_profile_id: 1,
        academic_year_id: 1,
        term_id: 1,
        program_id: 1,
        semester: 1,
        division_id: 2,
        teaching_group_id: null,
        admission_batch: '2025-26',
        enrollment_status: 'ACTIVE',
      },
    ],
    history: [],
    audits: [],
  });

  db.withTransaction = async (fn) => fn({ query: runQuery });
  try {
    const res = await promoteStudents({
      actor: { id: 99, role: 'SUPER_ADMIN', ipAddress: '127.0.0.1' },
      studentIds: [1],
      targetDivisionId: 56,
      targetAcademicYearId: 1,
      reason: 'Passed Sem 1',
    });

    assert.equal(res.promotedCount, 1);
    assert.equal(state.students.length, 1);
    assert.equal(state.students[0].semester, 2);
    assert.equal(state.students[0].division_id, 56);

    assert.equal(state.enrollments.length, 2);
    assert.equal(state.enrollments[0].enrollment_status, 'PROMOTED');
    assert.equal(state.enrollments[1].enrollment_status, 'ACTIVE');
    assert.equal(state.enrollments[1].semester, 2);

    assert.equal(state.history.length, 1);
    assert.equal(state.history[0].action_type, 'PROMOTION');
    assert.equal(state.history[0].from_semester, 1);
    assert.equal(state.history[0].to_semester, 2);
    assert.equal(state.audits.some((a) => a.action === 'STUDENT_PROMOTION_EXECUTED'), true);
  } finally {
    db.withTransaction = originalWithTx;
  }
});

test('reassignDivision rejects cross-semester moves and logs same-semester division changes', async () => {
  const originalWithTx = db.withTransaction;
  const { state, runQuery } = buildEnrollmentTestDb({
    academicYears: [{ id: 2, label: '2026-27' }],
    terms: [{ id: 3, academic_year_id: 2, term_type: 'ODD', academic_year_label: '2026-27' }],
    divisions: [
      { id: 1, program_id: 1, program_code: 'BCA', department_id: 1, total_semesters: 6, academic_year_id: 2, semester: 3, name: 'III-A', admission_batch: '2024-25' },
      { id: 4, program_id: 1, program_code: 'BCA', department_id: 1, total_semesters: 6, academic_year_id: 2, semester: 3, name: 'III-B', admission_batch: '2024-25' },
      { id: 5, program_id: 1, program_code: 'BCA', department_id: 1, total_semesters: 6, academic_year_id: 2, semester: 5, name: 'V-A', admission_batch: '2024-25' },
    ],
    teachingGroups: [],
    students: [
      {
        student_profile_id: 7,
        roll_number: '24032211046',
        student_name: 'Mukesh',
        program_id: 1,
        program_code: 'BCA',
        department_id: 1,
        semester: 3,
        division_id: 1,
        teaching_group_id: null,
        admission_batch: '2024-25',
        is_active: true,
      },
    ],
    enrollments: [
      {
        id: 20,
        student_profile_id: 7,
        academic_year_id: 2,
        term_id: 3,
        program_id: 1,
        semester: 3,
        division_id: 1,
        teaching_group_id: null,
        admission_batch: '2024-25',
        enrollment_status: 'ACTIVE',
      },
    ],
    history: [],
    audits: [],
  });

  db.withTransaction = async (fn) => fn({ query: runQuery });
  try {
    await assert.rejects(
      () =>
        reassignDivision({
          actor: { id: 17, role: 'HOD', ipAddress: '127.0.0.1' },
          departmentId: 1,
          studentProfileId: 7,
          targetDivisionId: 5,
        }),
      (err) => err.status === 400 && err.code === 'SEMESTER_MISMATCH'
    );

    const moved = await reassignDivision({
      actor: { id: 17, role: 'HOD', ipAddress: '127.0.0.1' },
      departmentId: 1,
      studentProfileId: 7,
      targetDivisionId: 4,
      reason: 'Section balance',
    });

    assert.equal(moved.divisionId, 4);
    assert.equal(state.enrollments[0].enrollment_status, 'REASSIGNED');
    assert.equal(state.enrollments[1].enrollment_status, 'ACTIVE');
    assert.equal(state.enrollments[1].division_id, 4);
    assert.equal(state.history[0].action_type, 'DIVISION_REASSIGN');
  } finally {
    db.withTransaction = originalWithTx;
  }
});

test('HOD department isolation rejects viewing another department student history', async () => {
  const originalQuery = db.query;
  db.query = async () => ({
    rowCount: 1,
    rows: [
      {
        id: 7,
        roll_number: '24032211046',
        program_id: 1,
        semester: 3,
        division_id: 1,
        department_id: 1,
        student_name: 'Mukesh',
      },
    ],
  });
  try {
    await assert.rejects(
      () => getStudentEnrollmentHistory(7, { departmentId: 2 }),
      (err) => err.status === 403 && err.code === 'FORBIDDEN'
    );
  } finally {
    db.query = originalQuery;
  }
});
