const assert = require('node:assert/strict');
const test = require('node:test');
const db = require('../config/db');
const facultyScoreService = require('../services/facultyScoreService');
const hodScoreService = require('../services/hodScoreService');
const studentService = require('../services/studentService');
const notificationService = require('../services/notificationService');

const PRACTICAL_COMPONENTS = [
  { component_key: 'assignment', label: 'Assignment-1', max_marks: 5, rule: 'plain', owner_scope: 'shared', rule_config: {}, sort_order: 1 },
  { component_key: 'journal', label: 'Journal-1', max_marks: 5, rule: 'plain', owner_scope: 'shared', rule_config: {}, sort_order: 2 },
  { component_key: 'practical', label: 'Practical-1', max_marks: 10, rule: 'plain', owner_scope: 'shared', rule_config: {}, sort_order: 3 },
  { component_key: 'viva', label: 'Viva-1', max_marks: 5, rule: 'plain', owner_scope: 'shared', rule_config: {}, sort_order: 4 },
  {
    component_key: 'internal_best',
    label: 'Internal Assessment',
    max_marks: 20,
    rule: 'best_of',
    owner_scope: 'shared',
    rule_config: { inputs: [{ key: 'int1', label: 'IA-1', max: 20 }, { key: 'int2', label: 'IA-2', max: 20 }], scaleFrom: 20, scaleTo: 20 },
    sort_order: 5,
  },
  { component_key: 'attendance', label: 'Attendance', max_marks: 5, rule: 'attendance_slab', owner_scope: 'shared', rule_config: { slabs: [] }, sort_order: 6 },
];

function createPhase3Harness(t) {
  const state = {
    departments: [
      { id: 1, hod_user_id: 17, code: 'CS', name: 'Computer Studies' },
      { id: 2, hod_user_id: 99, code: 'MGMT', name: 'Management' },
    ],
    users: [
      { id: 17, name: 'Savan K. Patel', role: 'HOD' },
      { id: 99, name: 'Other Dept HOD', role: 'HOD' },
      { id: 19, name: 'Nilesh B. Patel', role: 'FACULTY' },
      { id: 20, name: 'Swati V. Patel', role: 'FACULTY' },
      { id: 25, name: 'Mukesh Joshi', role: 'STUDENT' },
    ],
    subject: {
      id: 2,
      code: 'U33A1OOP',
      name: 'Object Oriented Concepts and Programming',
      department_id: 1,
      program_id: 1,
      semester: 3,
      credits: 4,
      is_elective: false,
      course_type: 'MAJOR',
      lecture_credits: 2,
      practical_credits: 2,
      lecture_hours: 2,
      practical_hours: 4,
      has_practical: true,
      ce_max: 50,
      see_max: 50,
      total_marks: 100,
      admission_batch: '2024-25',
      source_document: 'Sem III 2024 batch PDF',
    },
    division: { id: 1, name: 'III-A', program_id: 1, program_code: 'BCA', program_name: 'BCA', semester: 3, admission_batch: '2024-25' },
    term: { id: 3, term_type: 'ODD', is_active: true, academic_year_id: 2, academic_year_label: '2026-27' },
    studentProfile: { id: 7, user_id: 25, roll_number: '24032211046', division_id: 1, program_id: 1, semester: 3, admission_batch: '2024-25' },
    allocations: [
      { id: 5, faculty_id: 19, subject_id: 2, division_id: 1, term_id: 3, teaching_group_id: null, role: 'PRIMARY', is_active: true, academic_year_id: 2 },
      { id: 6, faculty_id: 20, subject_id: 2, division_id: 1, term_id: 3, teaching_group_id: null, role: 'CO_TEACHER', is_active: true, academic_year_id: 2 },
    ],
    sheets: [],
    approvals: [
      // Pre-existing cross-department approval row (department 2) to test HOD isolation
      {
        id: 90,
        department_id: 2,
        academic_year_id: 2,
        term_id: 3,
        subject_id: 88,
        division_id: 9,
        status: 'SUBMITTED',
        return_reason: null,
        submitted_by: 88,
        submitted_at: '2026-12-12T10:00:00Z',
        reviewed_by: null,
        reviewed_at: null,
      },
    ],
    reviews: [],
    marks: [],
    notifications: [],
    audits: [],
    nextIds: { sheet: 10, approval: 10, review: 10, mark: 10, notif: 10 },
  };

  const findApproval = (id) => state.approvals.find((a) => a.id === Number(id));
  const findApprovalByScope = (subjId, divId, termId) =>
    state.approvals.find(
      (a) => a.subject_id === Number(subjId) && a.division_id === Number(divId) && a.term_id === Number(termId)
    );

  const runSql = async (sql, params = []) => {
    if (sql.includes('FROM departments d') && sql.includes('d.hod_user_id = $1')) {
      const d = state.departments.find((x) => x.hod_user_id === Number(params[0]));
      return d ? { rowCount: 1, rows: [{ id: d.id }] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('SELECT id, division_id, admission_batch FROM student_profiles WHERE user_id = $1')) {
      return Number(params[0]) === state.studentProfile.user_id
        ? { rowCount: 1, rows: [state.studentProfile] }
        : { rowCount: 0, rows: [] };
    }
    if (sql.includes('FROM student_profiles sp') && sql.includes('WHERE sp.user_id = $1')) {
      if (Number(params[0]) !== state.studentProfile.user_id) return { rowCount: 0, rows: [] };
      const u = state.users.find((x) => x.id === state.studentProfile.user_id);
      return {
        rowCount: 1,
        rows: [
          {
            ...state.studentProfile,
            name: u.name,
            email: 'mukesh@college.edu.in',
            program_code: 'BCA',
            program_name: 'BCA',
            total_semesters: 6,
            department_code: 'CS',
            department_name: 'Computer Studies',
            division_name: 'III-A',
            division_admission_batch: '2024-25',
            teaching_group_code: 'B1',
            academic_year_label: '2026-27',
            academic_year_starts_on: '2026-07-01',
            academic_year_ends_on: '2027-06-30',
          },
        ],
      };
    }
    if (sql.includes('FROM class_allocations ca') && sql.includes('WHERE ca.id = $1 AND ca.faculty_id = $2')) {
      const alloc = state.allocations.find((a) => a.id === Number(params[0]) && a.faculty_id === Number(params[1]));
      if (!alloc) return { rowCount: 0, rows: [] };
      const sheet = state.sheets.find((sh) => sh.allocation_id === alloc.id);
      const appr = findApprovalByScope(alloc.subject_id, alloc.division_id, alloc.term_id);
      const revUser = appr?.reviewed_by ? state.users.find((u) => u.id === appr.reviewed_by) : null;
      return {
        rowCount: 1,
        rows: [
          {
            allocation_id: alloc.id,
            academic_year_id: alloc.academic_year_id,
            term_id: alloc.term_id,
            faculty_id: alloc.faculty_id,
            subject_id: alloc.subject_id,
            division_id: alloc.division_id,
            teaching_group_id: alloc.teaching_group_id,
            allocation_is_active: alloc.is_active,
            allocation_role: alloc.role,
            effective_from: '2026-12-01',
            effective_to: null,
            term_type: state.term.term_type,
            term_is_active: true,
            term_academic_year_label: state.term.academic_year_label,
            ...state.subject,
            subject_code: state.subject.code,
            subject_name: state.subject.name,
            program_code: 'BCA',
            program_name: 'BCA',
            division_name: state.division.name,
            division_admission_batch: state.division.admission_batch,
            teaching_group_code: null,
            teaching_group_type: null,
            sheet_id: sheet?.id || null,
            subject_type: sheet?.subject_type || 'practical',
            subject_total: sheet?.subject_total || 100,
            sheet_status: sheet?.status || null,
            edit_count: sheet?.edit_count || 0,
            submitted_at: sheet?.submitted_at || null,
            sheet_updated_at: sheet?.updated_at || null,
            approval_id: appr?.id || null,
            approval_status: appr?.status || null,
            approval_return_reason: appr?.return_reason || null,
            approval_reviewed_at: appr?.reviewed_at || null,
            approval_submitted_at: appr?.submitted_at || null,
            approval_reviewed_by_name: revUser?.name || null,
          },
        ],
      };
    }
    if (sql.includes('FROM assessment_profiles') && sql.includes('WHERE code = $1')) {
      return {
        rowCount: 1,
        rows: [{ code: 'practical', label: 'Practical (100 marks · CE 50)', has_practical: true, subject_total: 100, ce_max: 50 }],
      };
    }
    if (sql.includes('FROM assessment_profiles')) {
      return {
        rowCount: 1,
        rows: [{ code: 'practical', label: 'Practical (100 marks · CE 50)', has_practical: true, subject_total: 100, ce_max: 50 }],
      };
    }
    if (sql.includes('FROM assessment_components')) {
      return {
        rowCount: PRACTICAL_COMPONENTS.length,
        rows: PRACTICAL_COMPONENTS.map((c, idx) => ({ id: idx + 1, profile_code: 'practical', ...c })),
      };
    }
    if (sql.includes('SELECT name FROM users WHERE id = $1')) {
      const u = state.users.find((x) => x.id === Number(params[0]));
      return u ? { rowCount: 1, rows: [{ name: u.name }] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('FROM student_profiles sp') && sql.includes('LEFT JOIN attendance_records ar')) {
      const stu = state.studentProfile;
      const u = state.users.find((x) => x.id === stu.user_id);
      return {
        rowCount: 1,
        rows: [
          {
            id: stu.id,
            student_profile_id: stu.id,
            roll_number: stu.roll_number,
            student_name: u.name,
            teaching_group_code: 'B1',
            present_classes: 18,
            total_classes: 20,
          },
        ],
      };
    }
    if (sql.includes('FROM student_subject_component_marks m')) {
      const rows = state.marks
        .filter((m) => m.subject_id === Number(params[0]) && params[1].includes(m.student_profile_id))
        .map((m) => {
          const u = state.users.find((x) => x.id === m.updated_by);
          return { ...m, updated_by_name: u?.name || 'Faculty' };
        });
      return { rowCount: rows.length, rows };
    }
    if (sql.includes('INSERT INTO faculty_score_sheets')) {
      const allocationId = params[1];
      let sheet = state.sheets.find((s) => s.allocation_id === allocationId);
      if (!sheet) {
        sheet = {
          id: ++state.nextIds.sheet,
          department_id: params[0],
          allocation_id: allocationId,
          academic_year_id: params[2],
          subject_id: params[3],
          division_id: params[4],
          teaching_group_id: params[5],
          faculty_id: params[6],
          subject_type: params[7],
          subject_total: params[8],
          status: params[9],
          submitted_at: params[10],
          submitted_by: params[11],
          edit_count: 0,
          updated_at: new Date().toISOString(),
        };
        state.sheets.push(sheet);
      } else {
        Object.assign(sheet, {
          status: params[9],
          submitted_at: params[10] || sheet.submitted_at,
          submitted_by: params[11] || sheet.submitted_by,
          updated_at: new Date().toISOString(),
        });
      }
      return { rowCount: 1, rows: [{ id: sheet.id }] };
    }
    if (sql.includes('INSERT INTO student_subject_component_marks')) {
      const [studentProfileId, subjectId, academicYearId, key, val, updatedBy, sourceAllocId] = params;
      let existing = state.marks.find(
        (m) => m.student_profile_id === studentProfileId && m.subject_id === subjectId && m.component_key === key
      );
      if (!existing) {
        existing = {
          id: ++state.nextIds.mark,
          student_profile_id: studentProfileId,
          subject_id: subjectId,
          academic_year_id: academicYearId,
          component_key: key,
          raw_value: val,
          updated_by: updatedBy,
          source_allocation_id: sourceAllocId,
          updated_at: new Date().toISOString(),
        };
        state.marks.push(existing);
      } else {
        Object.assign(existing, {
          raw_value: val,
          updated_by: updatedBy,
          source_allocation_id: sourceAllocId,
          updated_at: new Date().toISOString(),
        });
      }
      return { rowCount: 1, rows: [{ id: existing.id }] };
    }
    if (sql.includes('INSERT INTO subject_ce_approvals')) {
      const [deptId, ayId, termId, subjId, divId, nextStatus, submittedBy, submittedAt] = params;
      let appr = findApprovalByScope(subjId, divId, termId);
      if (!appr) {
        appr = {
          id: ++state.nextIds.approval,
          department_id: deptId,
          academic_year_id: ayId,
          term_id: termId,
          subject_id: subjId,
          division_id: divId,
          status: nextStatus,
          return_reason: null,
          submitted_by: submittedBy,
          submitted_at: submittedAt,
          reviewed_by: null,
          reviewed_at: null,
        };
        state.approvals.push(appr);
      } else {
        appr.status = nextStatus;
        if (nextStatus === 'SUBMITTED') appr.return_reason = null;
        appr.submitted_by = submittedBy || appr.submitted_by;
        appr.submitted_at = submittedAt || appr.submitted_at;
      }
      return { rowCount: 1, rows: [{ id: appr.id }] };
    }
    if (sql.includes('UPDATE faculty_score_sheets fss')) {
      if (params.length === 7) {
        const [approvalId, effectiveStatus, subAt, subBy, subjId, divId] = params;
        for (const sh of state.sheets) {
          if (sh.subject_id === subjId && sh.division_id === divId) {
            sh.ce_approval_id = approvalId;
            if (effectiveStatus === 'SUBMITTED') {
              sh.status = 'SUBMITTED';
              sh.submitted_at = sh.submitted_at || subAt;
              sh.submitted_by = sh.submitted_by || subBy;
            }
          }
        }
      } else if (params.length === 4) {
        const [approvalId, subjId, divId] = params;
        const nextStatus = sql.includes("'APPROVED'") ? 'APPROVED' : 'RETURNED';
        for (const sh of state.sheets) {
          if (sh.subject_id === subjId && sh.division_id === divId) {
            sh.ce_approval_id = approvalId;
            sh.status = nextStatus;
            if (nextStatus === 'RETURNED') sh.edit_count += 1;
          }
        }
      }
      return { rowCount: 1, rows: [] };
    }
    if (sql.includes('INSERT INTO ce_approval_reviews')) {
      let row;
      if (sql.includes("'APPROVED'")) {
        row = {
          id: ++state.nextIds.review,
          approval_id: params[0],
          action: 'APPROVED',
          from_status: 'SUBMITTED',
          to_status: 'APPROVED',
          actor_user_id: params[1],
          reason: params[2] || null,
          created_at: new Date().toISOString(),
        };
      } else if (sql.includes("'RETURNED'")) {
        row = {
          id: ++state.nextIds.review,
          approval_id: params[0],
          action: 'RETURNED',
          from_status: 'SUBMITTED',
          to_status: 'RETURNED',
          actor_user_id: params[1],
          reason: params[2] || null,
          created_at: new Date().toISOString(),
        };
      } else {
        row = {
          id: ++state.nextIds.review,
          approval_id: params[0],
          action: 'SUBMITTED',
          from_status: params[1],
          to_status: 'SUBMITTED',
          actor_user_id: params[2],
          reason: null,
          created_at: new Date().toISOString(),
        };
      }
      state.reviews.unshift(row);
      return { rowCount: 1, rows: [{ id: row.id }] };
    }
    if (sql.includes('SELECT sca.*') && sql.includes('FROM subject_ce_approvals sca')) {
      const appr = findApproval(params[0]);
      if (!appr) return { rowCount: 0, rows: [] };
      const subUser = appr.submitted_by ? state.users.find((u) => u.id === appr.submitted_by) : null;
      const revUser = appr.reviewed_by ? state.users.find((u) => u.id === appr.reviewed_by) : null;
      return {
        rowCount: 1,
        rows: [
          {
            ...appr,
            ...state.subject,
            id: appr.id,
            department_id: appr.department_id,
            subject_id: appr.subject_id,
            division_id: appr.division_id,
            term_id: appr.term_id,
            subject_code: state.subject.code,
            subject_name: state.subject.name,
            division_name: state.division.name,
            program_code: 'BCA',
            program_name: 'BCA',
            term_type: 'ODD',
            term_is_active: true,
            academic_year_label: '2026-27',
            submitted_by_name: subUser?.name || null,
            reviewed_by_name: revUser?.name || null,
          },
        ],
      };
    }
    if (sql.includes('UPDATE subject_ce_approvals')) {
      const appr = findApproval(params[0]);
      if (sql.includes("status = 'APPROVED'")) {
        appr.status = 'APPROVED';
        appr.return_reason = null;
        appr.reviewed_by = params[1];
        appr.reviewed_at = new Date().toISOString();
      } else {
        appr.status = 'RETURNED';
        appr.return_reason = params[1];
        appr.reviewed_by = params[2];
        appr.reviewed_at = new Date().toISOString();
      }
      return { rowCount: 1, rows: [] };
    }
    if (sql.includes('FROM ce_approval_reviews r')) {
      const rows = state.reviews
        .filter((r) => r.approval_id === Number(params[0]))
        .map((r) => ({ ...r, actor_name: state.users.find((u) => u.id === r.actor_user_id)?.name || 'User' }));
      return { rowCount: rows.length, rows };
    }
    if (sql.includes('FROM class_allocations ca') && sql.includes('ORDER BY ca.is_active DESC')) {
      const rows = state.allocations
        .filter((a) => a.subject_id === Number(params[0]) && a.division_id === Number(params[1]))
        .map((a) => ({
          allocation_id: a.id,
          faculty_id: a.faculty_id,
          role: a.role,
          is_active: a.is_active,
          faculty_name: state.users.find((u) => u.id === a.faculty_id)?.name,
          short_code: 'FAC',
          teaching_group_code: null,
        }));
      return { rowCount: rows.length, rows };
    }
    if (sql.includes('FROM student_notifications') && sql.includes('WHERE subject_id = $1')) {
      const rows = state.notifications
        .filter((n) => n.subject_id === Number(params[0]) && n.category === 'MARKS')
        .map((n) => ({
          student_profile_id: n.student_profile_id,
          marks_signature: n.payload?.marksSignature || null,
          sheet_status: n.payload?.sheetStatus || null,
        }));
      return { rowCount: rows.length, rows: rows.slice(-1) };
    }
    if (sql.includes('INSERT INTO student_notifications')) {
      const n = {
        id: ++state.nextIds.notif,
        student_profile_id: params[0],
        department_id: params[1],
        subject_id: params[2],
        category: 'MARKS',
        title: params[3],
        message: params[4],
        payload: JSON.parse(params[5]),
        actor_user_id: params[6],
        is_read: false,
        read_at: null,
        created_at: new Date().toISOString(),
      };
      state.notifications.push(n);
      return { rowCount: 1, rows: [{ id: n.id }] };
    }
    if (sql.includes('FROM student_notifications sn') && sql.includes('ORDER BY sn.created_at DESC')) {
      const rows = state.notifications.filter((n) => {
        if (n.student_profile_id !== Number(params[0])) return false;
        if (n.category !== 'MARKS') return true;
        return state.approvals.some(
          (a) => a.subject_id === n.subject_id && a.division_id === params[2] && a.status === 'APPROVED'
        );
      });
      return {
        rowCount: rows.length,
        rows: rows.map((n) => ({
          ...n,
          subject_code: state.subject.code,
          subject_name: state.subject.name,
          actor_name: state.users.find((u) => u.id === n.actor_user_id)?.name || 'HOD',
        })),
      };
    }
    if (sql.includes('SELECT COUNT(*)::int AS unread') && sql.includes('FROM student_notifications sn')) {
      const count = state.notifications.filter((n) => {
        if (n.student_profile_id !== Number(params[0]) || n.is_read) return false;
        if (n.category !== 'MARKS') return true;
        return state.approvals.some(
          (a) => a.subject_id === n.subject_id && a.division_id === params[2] && a.status === 'APPROVED'
        );
      }).length;
      return { rowCount: 1, rows: [{ unread: count }] };
    }
    if (sql.includes('FROM student_notifications sn') && sql.includes('WHERE sn.id = $1')) {
      const n = state.notifications.find((x) => x.id === Number(params[0]) && x.student_profile_id === Number(params[1]));
      if (!n) return { rowCount: 0, rows: [] };
      return {
        rowCount: 1,
        rows: [
          {
            ...n,
            subject_code: state.subject.code,
            subject_name: state.subject.name,
            subject_semester: 3,
            actor_name: 'Savan K. Patel',
          },
        ],
      };
    }
    if (sql.includes('FROM subject_ce_approvals') && sql.includes("status = 'APPROVED'") && sql.includes('WHERE subject_id = $1')) {
      const a = state.approvals.find(
        (x) => x.subject_id === Number(params[0]) && x.division_id === Number(params[1]) && x.status === 'APPROVED'
      );
      return a ? { rowCount: 1, rows: [a] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('UPDATE student_notifications SET is_read = TRUE')) {
      const n = state.notifications.find((x) => x.id === Number(params[0]));
      if (n) n.is_read = true;
      return { rowCount: 1, rows: [] };
    }
    if (sql.includes('FROM subjects WHERE id = $1')) {
      return { rowCount: 1, rows: [state.subject] };
    }
    if (sql.includes('FROM faculty_score_sheets fss')) {
      const sh = state.sheets[0];
      return sh ? { rowCount: 1, rows: [{ ...sh, faculty_name: 'Nilesh B. Patel' }] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('FROM student_subject_component_marks') && sql.includes('WHERE student_profile_id = $1 AND subject_id = $2')) {
      const rows = state.marks.filter((m) => m.student_profile_id === params[0] && m.subject_id === params[1]);
      return { rowCount: rows.length, rows };
    }
    if (sql.includes('FROM attendance_records') && sql.includes('WHERE student_profile_id = $1 AND subject_id = $2')) {
      return { rowCount: 1, rows: [{ present_classes: 18, total_classes: 20 }] };
    }
    if (sql.includes('FROM subject_ce_approvals sca') && sql.includes("sca.status = 'APPROVED'")) {
      const rows = state.approvals
        .filter((a) => a.division_id === Number(params[0]) && a.status === 'APPROVED')
        .map((a) => ({
          approval_id: a.id,
          subject_id: a.subject_id,
          division_id: a.division_id,
          term_id: a.term_id,
          status: a.status,
          reviewed_at: a.reviewed_at,
          ...state.subject,
          subject_code: state.subject.code,
          subject_name: state.subject.name,
          term_type: 'ODD',
          academic_year_label: '2026-27',
          reviewed_by_name: 'Savan K. Patel',
        }));
      return { rowCount: rows.length, rows };
    }
    if (sql.includes('FROM student_subject_component_marks') && sql.includes('ANY($2::int[])')) {
      const rows = state.marks.filter(
        (m) => m.student_profile_id === params[0] && params[1].includes(m.subject_id)
      );
      return { rowCount: rows.length, rows };
    }
    if (sql.includes('FROM attendance_records') && sql.includes('GROUP BY subject_id')) {
      return { rowCount: 1, rows: [{ subject_id: state.subject.id, present_classes: 18, total_classes: 20 }] };
    }
    if (sql.includes('INSERT INTO audit_logs')) {
      state.audits.push({
        actorUserId: params[0],
        actorRole: params[1],
        action: params[2],
        entityType: params[3],
        entityId: params[4],
        details: JSON.parse(params[5]),
      });
      return { rowCount: 1, rows: [] };
    }
    throw new Error(`Unexpected SQL in phase3CeApproval test: ${sql}`);
  };

  const qMock = t.mock.method(db, 'query', runSql);
  const txMock = t.mock.method(db, 'withTransaction', async (fn) => fn({ query: runSql }));
  t.after(() => {
    qMock.mock.restore();
    txMock.mock.restore();
  });

  return state;
}

const COMPLETE_MARKS = {
  assignment: '5',
  journal: '5',
  practical: '9',
  viva: '5',
  int1: '18',
  int2: '19',
  attendance: '4',
};

test('Phase 3: full CE approval lifecycle (DRAFT -> SUBMITTED -> RETURNED -> SUBMITTED -> APPROVED) and co-teacher sync', async (t) => {
  const state = createPhase3Harness(t);

  // 1. Save draft silently; student marks hidden & zero student notifications created
  const draft = await facultyScoreService.saveScoreDraft(19, 5, {
    entries: [{ studentProfileId: 7, marks: COMPLETE_MARKS }],
  });
  assert.equal(draft.subject.status, 'DRAFT');
  assert.equal(draft.subject.locked, false);
  assert.equal(state.notifications.length, 0);

  // saveAndNotifyScoreDraft must NOT notify students before HOD approval
  const draftNotify = await facultyScoreService.saveAndNotifyScoreDraft(19, 5, { entries: [] });
  assert.equal(draftNotify.notifiedCount, 0);
  assert.equal(state.notifications.length, 0);

  // Student sees no internal marks yet
  const beforeApproveInternal = await studentService.getInternalMarks(25);
  assert.equal(beforeApproveInternal.subjects.length, 0);

  // 2. Faculty submits -> SUBMITTED; co-teacher (allocation 6) also sees SUBMITTED & is locked
  const submitted = await facultyScoreService.submitScoreSheet(19, 5, { entries: [] });
  assert.equal(submitted.subject.status, 'SUBMITTED');
  assert.equal(submitted.subject.locked, true);
  assert.equal(submitted.notifiedCount, 0);
  assert.equal(state.notifications.length, 0);

  const coTeacherView = await facultyScoreService.getScoreSheetDetail(20, 6);
  assert.equal(coTeacherView.subject.status, 'SUBMITTED');
  assert.equal(coTeacherView.subject.locked, true);

  // 3. Student still cannot see SUBMITTED internal marks
  const duringSubmittedInternal = await studentService.getInternalMarks(25);
  assert.equal(duringSubmittedInternal.subjects.length, 0);

  // 4. HOD returns with reason -> RETURNED; reason stored in immutable review history & visible to co-teacher
  const returned = await hodScoreService.returnScores(17, submitted.subject.approvalId, {
    reason: 'Recheck Viva mark for roll 24032211046',
  });
  assert.equal(returned.approval.status, 'RETURNED');
  assert.equal(returned.approval.returnReason, 'Recheck Viva mark for roll 24032211046');

  const coAfterReturn = await facultyScoreService.getScoreSheetDetail(20, 6);
  assert.equal(coAfterReturn.subject.status, 'RETURNED');
  assert.equal(coAfterReturn.subject.locked, false);
  assert.equal(coAfterReturn.subject.returnReason, 'Recheck Viva mark for roll 24032211046');

  // Student STILL cannot see RETURNED marks
  assert.equal((await studentService.getInternalMarks(25)).subjects.length, 0);

  // 5. Co-teacher edits Viva and resubmits -> SUBMITTED
  const resubmitted = await facultyScoreService.submitScoreSheet(20, 6, {
    entries: [{ studentProfileId: 7, marks: { viva: '4' } }],
  });
  assert.equal(resubmitted.subject.status, 'SUBMITTED');

  // 6. HOD approves -> APPROVED + immutable review row + audit log + student MARKS notification sent!
  const approved = await hodScoreService.approveScores(17, resubmitted.subject.approvalId);
  assert.equal(approved.approval.status, 'APPROVED');
  assert.equal(approved.notifiedCount, 1);
  assert.equal(state.notifications.length, 1);
  assert.equal(state.notifications[0].payload.sheetStatus, 'APPROVED');

  // Immutable review history recorded all 4 transitions in chronological/descending order
  assert.equal(state.reviews.length, 4);
  assert.deepEqual(
    state.reviews.map((r) => r.action),
    ['APPROVED', 'SUBMITTED', 'RETURNED', 'SUBMITTED']
  );

  // Audit logs captured SUBMITTED, RETURNED, SUBMITTED, APPROVED
  assert.ok(state.audits.some((a) => a.action === 'SCORES_SUBMITTED'));
  assert.ok(state.audits.some((a) => a.action === 'SCORES_RETURNED'));
  assert.ok(state.audits.some((a) => a.action === 'SCORES_APPROVED'));

  // 7. Student now sees APPROVED internal marks and notification detail!
  const studentMarks = await studentService.getInternalMarks(25);
  assert.equal(studentMarks.subjects.length, 1);
  assert.equal(studentMarks.subjects[0].status, 'APPROVED');
  assert.equal(studentMarks.subjects[0].marks.viva, '4');

  const notifs = await notificationService.listStudentNotifications(25, { category: 'MARKS' });
  assert.equal(notifs.notifications.length, 1);
  const notifDetail = await notificationService.getStudentNotificationDetail(25, notifs.notifications[0].id);
  assert.equal(notifDetail.detail.sheetStatus, 'APPROVED');
  assert.equal(notifDetail.detail.marks.viva, '4');
});

test('Phase 3: invalid transitions, faculty self-reopen, missing return reason, and cross-dept HOD access are blocked', async (t) => {
  const state = createPhase3Harness(t);

  // Cross-department HOD access (HOD 17 inspecting dept 2 approval id 90) -> 403 FORBIDDEN
  await assert.rejects(
    () => hodScoreService.getApprovalDetail(17, 90),
    (err) => err.status === 403 && err.code === 'FORBIDDEN'
  );
  await assert.rejects(
    () => hodScoreService.approveScores(17, 90),
    (err) => err.status === 403 && err.code === 'FORBIDDEN'
  );
  await assert.rejects(
    () => hodScoreService.returnScores(17, 90, { reason: 'Cross-dept tamper' }),
    (err) => err.status === 403 && err.code === 'FORBIDDEN'
  );

  // Save & submit sheet
  const submitted = await facultyScoreService.submitScoreSheet(19, 5, {
    entries: [{ studentProfileId: 7, marks: COMPLETE_MARKS }],
  });
  const approvalId = submitted.subject.approvalId;

  // Faculty self-reopen is rejected with 403 SELF_REOPEN_FORBIDDEN
  await assert.rejects(
    () => facultyScoreService.reopenScoreSheet(19, 5),
    (err) => err.status === 403 && err.code === 'SELF_REOPEN_FORBIDDEN'
  );

  // Editing or resubmitting a SUBMITTED sheet by faculty or co-teacher is blocked (409 SHEET_LOCKED)
  await assert.rejects(
    () => facultyScoreService.saveScoreDraft(19, 5, { entries: [{ studentProfileId: 7, marks: { viva: '3' } }] }),
    (err) => err.status === 409 && err.code === 'SHEET_LOCKED'
  );

  // HOD return without reason is rejected (400 VALIDATION_ERROR)
  await assert.rejects(
    () => hodScoreService.returnScores(17, approvalId, { reason: '   ' }),
    (err) => err.status === 400 && err.code === 'VALIDATION_ERROR'
  );

  // Student notification detail must block if a stale unapproved MARKS notification exists
  state.notifications.push({
    id: 999,
    student_profile_id: 7,
    department_id: 1,
    subject_id: 2,
    category: 'MARKS',
    title: 'Old unapproved marks',
    message: 'Unapproved',
    payload: { sheetStatus: 'SUBMITTED' },
    actor_user_id: 19,
    is_read: false,
    created_at: new Date().toISOString(),
  });
  // Unapproved notification hidden from list AND blocked on detail endpoint
  const listBefore = await notificationService.listStudentNotifications(25, { category: 'MARKS' });
  assert.equal(listBefore.notifications.length, 0);
  await assert.rejects(
    () => notificationService.getStudentNotificationDetail(25, 999),
    (err) => err.status === 403 && err.code === 'MARKS_NOT_APPROVED'
  );

  // Approve record; subsequent faculty edit attempt is blocked with 409 SHEET_APPROVED,
  // and approving an already APPROVED record is blocked with 409 INVALID_STATE_TRANSITION.
  await hodScoreService.approveScores(17, approvalId);
  await assert.rejects(
    () => facultyScoreService.saveScoreDraft(19, 5, { entries: [{ studentProfileId: 7, marks: { viva: '2' } }] }),
    (err) => err.status === 409 && err.code === 'SHEET_APPROVED'
  );
  await assert.rejects(
    () => hodScoreService.approveScores(17, approvalId),
    (err) => err.status === 409 && err.code === 'INVALID_STATE_TRANSITION'
  );
});

test('Phase 3: HOD queue supports server-side ACTION filter, termId, search q, pagination, and filter metadata', async (t) => {
  const captured = [];
  const sampleRow = {
    id: 1,
    department_id: 1,
    academic_year_id: 2,
    term_id: 3,
    subject_id: 10,
    division_id: 5,
    status: 'SUBMITTED',
    return_reason: null,
    submitted_at: '2026-12-20T10:00:00Z',
    reviewed_at: null,
    updated_at: '2026-12-20T10:00:00Z',
    subject_code: 'U33A1OOP',
    subject_name: 'Object Oriented Concepts and Programming',
    semester: 3,
    course_type: 'MAJOR',
    has_practical: true,
    ce_max: 50,
    see_max: 50,
    total_marks: 100,
    admission_batch: '2024-25',
    program_code: 'BCA',
    program_name: 'BCA',
    division_name: 'III-A',
    term_type: 'ODD',
    term_is_active: true,
    academic_year_label: '2026-27',
    submitted_by_name: 'Nilesh B. Patel',
    reviewed_by_name: null,
    student_count: 10,
    faculty_list: [{ id: 19, name: 'Nilesh B. Patel', shortCode: 'NBP', role: 'PRIMARY', groupCode: null }],
  };

  const qMock = t.mock.method(db, 'query', async (sql, params = []) => {
    if (sql.includes('FROM departments d') && sql.includes('d.hod_user_id = $1')) {
      return { rowCount: 1, rows: [{ id: 1 }] };
    }
    captured.push({ sql, params });
    if (sql.includes('SELECT DISTINCT') && sql.includes('sca.term_id')) {
      return {
        rowCount: 2,
        rows: [
          {
            term_id: 3,
            term_type: 'ODD',
            term_is_active: true,
            academic_year_label: '2026-27',
            semester: 3,
            division_id: 5,
            division_name: 'III-A',
            program_code: 'BCA',
            program_name: 'BCA',
          },
          {
            term_id: 1,
            term_type: 'EVEN',
            term_is_active: false,
            academic_year_label: '2025-26',
            semester: 2,
            division_id: 4,
            division_name: 'II-A',
            program_code: 'BCA',
            program_name: 'BCA',
          },
        ],
      };
    }
    if (sql.includes('COUNT(*) FILTER')) {
      return { rowCount: 1, rows: [{ total: 40, submitted: 2, returned: 1, approved: 35, draft: 2 }] };
    }
    if (sql.includes('SELECT COUNT(*)::int AS total')) {
      return { rowCount: 1, rows: [{ total: 35 }] };
    }
    return { rowCount: 1, rows: [sampleRow] };
  });
  t.after(() => qMock.mock.restore());

  const actionRes = await hodScoreService.listApprovalQueue(17, {
    status: 'ACTION',
    termId: 3,
    q: 'OOP',
    limit: 25,
    offset: 10,
  });

  const mainQuery = captured.find((c) => c.sql.includes('SELECT sca.id'));
  assert.ok(mainQuery, 'expected main queue query');
  assert.match(mainQuery.sql, /sca\.status IN \('SUBMITTED', 'RETURNED'\)/);
  assert.match(mainQuery.sql, /sca\.term_id = \$\d+/);
  assert.match(mainQuery.sql, /ILIKE \$\d+/);
  assert.match(mainQuery.sql, /LIMIT \$\d+ OFFSET \$\d+/);
  assert.deepEqual(mainQuery.params, [1, 3, '%OOP%', 25, 10]);

  assert.equal(actionRes.pagination.total, 35);
  assert.equal(actionRes.pagination.limit, 25);
  assert.equal(actionRes.pagination.offset, 10);
  assert.equal(actionRes.pagination.hasMore, true);
  assert.equal(actionRes.filters.terms.length, 2);
  assert.equal(actionRes.filters.terms[0].id, 3);
  assert.deepEqual(actionRes.filters.semesters, [2, 3]);
  assert.equal(actionRes.filters.divisions.length, 2);
  assert.equal(actionRes.queue.length, 1);

  // Verify APPROVED orders by reviewed_at DESC and caps limit at 100
  captured.length = 0;
  await hodScoreService.listApprovalQueue(17, { status: 'APPROVED', limit: 999 });
  const approvedQuery = captured.find((c) => c.sql.includes('SELECT sca.id'));
  assert.match(approvedQuery.sql, /sca\.reviewed_at DESC NULLS LAST/);
  assert.ok(approvedQuery.params.includes(100));
});
