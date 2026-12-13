const assert = require('node:assert/strict');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { matchesBatch } = require('../utils/batchScope');
const { COURSE_MASTER } = require('../db/seeds/masterData');
const facultyRouter = require('../routes/faculty.routes');
const {
  resolveProfileCode,
  validateProfileConfig,
  validateProfileAgainstSubject,
  attendanceMarksFromSlabs,
  extractInputFields,
  evaluateProfileScore,
  isInvalidCell,
  normalizeScoreValue,
  listAssignedScoreSubjects,
  getScoreSheetDetail,
  upsertScoreSheetAndEntries,
  saveScoreDraft,
  saveAndNotifyScoreDraft,
  submitScoreSheet,
} = require('../services/facultyScoreService');

const PROFILES = {
  'theory-50': {
    profile: { code: 'theory-50', label: 'Theory (50 marks · CE 25)', hasPractical: false, subjectTotal: 50, ceMax: 25 },
    components: [
      { component_key: 'assignment', label: 'Assignment-1', max_marks: 5, rule: 'plain', owner_scope: 'lecture', rule_config: {} },
      { component_key: 'viva', label: 'Viva-1', max_marks: 5, rule: 'plain', owner_scope: 'lecture', rule_config: {} },
      {
        component_key: 'internal_best',
        label: 'Internal Assessment',
        max_marks: 10,
        rule: 'best_of',
        owner_scope: 'lecture',
        rule_config: { inputs: [{ key: 'int1', label: 'IA-1', max: 20 }, { key: 'int2', label: 'IA-2', max: 20 }], scaleFrom: 20, scaleTo: 10 },
      },
      { component_key: 'attendance', label: 'Attendance', max_marks: 5, rule: 'attendance_slab', owner_scope: 'shared', rule_config: { slabs: [] } },
    ],
  },
  'theory-100': {
    profile: { code: 'theory-100', label: 'Theory (100 marks · CE 50)', hasPractical: false, subjectTotal: 100, ceMax: 50 },
    components: [
      { component_key: 'assignment', label: 'Assignment-1', max_marks: 10, rule: 'plain', owner_scope: 'shared', rule_config: {} },
      { component_key: 'mcq', label: 'MCQ-1', max_marks: 10, rule: 'plain', owner_scope: 'shared', rule_config: {} },
      { component_key: 'viva', label: 'Viva-1', max_marks: 5, rule: 'plain', owner_scope: 'shared', rule_config: {} },
      {
        component_key: 'internal_best',
        label: 'Internal Assessment',
        max_marks: 20,
        rule: 'best_of',
        owner_scope: 'shared',
        rule_config: { inputs: [{ key: 'int1', label: 'IA-1', max: 20 }, { key: 'int2', label: 'IA-2', max: 20 }], scaleFrom: 20, scaleTo: 20 },
      },
      { component_key: 'attendance', label: 'Attendance', max_marks: 5, rule: 'attendance_slab', owner_scope: 'shared', rule_config: { slabs: [] } },
    ],
  },
  practical: {
    profile: { code: 'practical', label: 'Practical (100 marks · CE 50)', hasPractical: true, subjectTotal: 100, ceMax: 50 },
    components: [
      { component_key: 'assignment', label: 'Assignment-1', max_marks: 5, rule: 'plain', owner_scope: 'shared', rule_config: {} },
      { component_key: 'journal', label: 'Journal-1', max_marks: 5, rule: 'plain', owner_scope: 'shared', rule_config: {} },
      { component_key: 'practical', label: 'Practical-1', max_marks: 10, rule: 'plain', owner_scope: 'shared', rule_config: {} },
      { component_key: 'viva', label: 'Viva-1', max_marks: 5, rule: 'plain', owner_scope: 'shared', rule_config: {} },
      {
        component_key: 'internal_best',
        label: 'Internal Assessment',
        max_marks: 20,
        rule: 'best_of',
        owner_scope: 'shared',
        rule_config: { inputs: [{ key: 'int1', label: 'IA-1', max: 20 }, { key: 'int2', label: 'IA-2', max: 20 }], scaleFrom: 20, scaleTo: 20 },
      },
      { component_key: 'attendance', label: 'Attendance', max_marks: 5, rule: 'attendance_slab', owner_scope: 'shared', rule_config: { slabs: [] } },
    ],
  },
};

test('validateProfileConfig accepts profiles with empty attendance slabs and rejects sum != ce_max', () => {
  for (const entry of Object.values(PROFILES)) {
    assert.equal(validateProfileConfig(entry.profile, entry.components), true);
  }

  const broken = structuredClone(PROFILES['theory-100']);
  broken.components[0].max_marks = 5; // sums to 45 != 50
  assert.throws(
    () => validateProfileConfig(broken.profile, broken.components),
    (err) => err.code === 'INVALID_PROFILE_SUM'
  );
});

test('attendance marks distinguish Pending (null) from entered 0 and mark incomplete CE as Partial', () => {
  // Without slabs configured, unentered attendance is Pending -> Partial CE
  const unentered = evaluateProfileScore(
    { assignment: '10', mcq: '10', viva: '5', int1: '20', int2: '19', attendance: null },
    PROFILES['theory-100'].components,
    85,
    50
  );
  assert.equal(unentered.am, 0);
  assert.equal(unentered.suggestedAm, null);
  assert.equal(unentered.isComplete, false);
  assert.equal(unentered.ceStatus, 'PARTIAL');
  assert.deepEqual(unentered.pendingKeys, ['attendance']);
  assert.equal(unentered.total, 45);

  // An entered real 0 is Entered (complete), unlike Pending (null)
  const enteredZero = evaluateProfileScore(
    { assignment: '10', mcq: '10', viva: '5', int1: '20', int2: '19', attendance: '0' },
    PROFILES['theory-100'].components,
    85,
    50
  );
  assert.equal(enteredZero.am, 0);
  assert.equal(enteredZero.isComplete, true);
  assert.equal(enteredZero.ceStatus, 'COMPLETE');
  assert.deepEqual(enteredZero.pendingKeys, []);
  assert.equal(enteredZero.total, 45);

  assert.equal(normalizeScoreValue(undefined), undefined);
  assert.equal(normalizeScoreValue(''), null);
  assert.equal(normalizeScoreValue(null), null);
  assert.equal(normalizeScoreValue('0'), '0');

  // If custom slabs are provided in config, suggestedAm is computed while faculty entry still wins
  const customSlabs = [[80, 5], [60, 3], [0, 0]];
  assert.equal(attendanceMarksFromSlabs(82, customSlabs), 5);
  const withCustomConfig = structuredClone(PROFILES['theory-100']);
  withCustomConfig.components[4].rule_config = { slabs: customSlabs };
  const overridden = evaluateProfileScore(
    { assignment: '10', mcq: '10', viva: '5', int1: '20', int2: '20', attendance: '3' },
    withCustomConfig.components,
    82,
    50
  );
  assert.equal(overridden.suggestedAm, 5);
  assert.equal(overridden.am, 3);
  assert.equal(overridden.total, 48);

  assert.equal(isInvalidCell('6', 5), true);
  assert.equal(isInvalidCell('-1', 5), true);
  assert.equal(isInvalidCell('4.5', 5), false);

  // All components in practical profile are shared & editable
  const practFields = extractInputFields(PROFILES.practical.components);
  assert.equal(practFields.every((f) => f.editable && f.ownerScope === 'shared'), true);
});

test('evaluateProfileScore computes theory-100 (50), theory-50 (25), and practical (50) accurately', () => {
  const t100 = evaluateProfileScore(
    { assignment: '10', mcq: '10', viva: '5', int1: '20', int2: '19', attendance: '5' },
    PROFILES['theory-100'].components,
    74,
    50
  );
  assert.equal(t100.best, 20);
  assert.equal(t100.bestMax, 20);
  assert.equal(t100.am, 5);
  assert.equal(t100.internalMax, 50);
  assert.equal(t100.total, 50);

  const t50 = evaluateProfileScore(
    { assignment: '0', viva: '4', int1: '20', int2: '17', attendance: '4' },
    PROFILES['theory-50'].components,
    59,
    25
  );
  assert.equal(t50.best, 10);
  assert.equal(t50.bestMax, 10);
  assert.equal(t50.am, 4);
  assert.equal(t50.internalMax, 25);
  assert.equal(t50.total, 18);

  const prac = evaluateProfileScore(
    { assignment: '5', journal: '5', practical: '8', viva: '4', int1: '20', int2: '17', attendance: '5' },
    PROFILES.practical.components,
    76,
    50
  );
  assert.equal(prac.best, 20);
  assert.equal(prac.am, 5);
  assert.equal(prac.internalMax, 50);
  assert.equal(prac.total, 47);

  assert.equal(isInvalidCell('11', 10), true);
  assert.equal(normalizeScoreValue('a'), 'AB');
  const practFields = extractInputFields(PROFILES.practical.components);
  assert.equal(practFields.some((f) => f.k === 'attendance' && f.max === 5), true);
});

function expectedProfileFromCredits(subj) {
  if (subj.practicalCredits > 0) return 'practical';
  if (subj.lectureCredits === 4 && subj.practicalCredits === 0) return 'theory-100';
  if (subj.lectureCredits === 2 && subj.practicalCredits === 0) return 'theory-50';
  return null;
}

function assertSemesterScheme(rows, { admissionBatch, semester, expectedElectivesCount }) {
  assert.ok(rows.length > 0, `Expected rows for ${admissionBatch} Sem ${semester}`);

  for (const subj of rows) {
    assert.equal(subj.admissionBatch, admissionBatch);
    assert.ok(subj.sourceDocument, `Missing sourceDocument for ${subj.code}`);
    assert.equal(subj.ceMax + subj.seeMax, subj.totalMarks, `${subj.code}: ce+see != total`);
    assert.equal(subj.lectureCredits + subj.practicalCredits, subj.credits, `${subj.code}: credits mismatch`);

    const profileCode = resolveProfileCode(subj);
    assert.equal(profileCode, expectedProfileFromCredits(subj), `${subj.code}: credit/profile rule mismatch`);

    const entry = PROFILES[profileCode];
    assert.ok(entry, `Missing profile ${profileCode} for ${subj.code}`);
    assert.equal(validateProfileAgainstSubject(subj, entry.profile, entry.components), true);
    const compSum = entry.components.reduce((acc, comp) => acc + Number(comp.max_marks), 0);
    assert.equal(compSum, subj.ceMax, `${subj.code}: component sum != ceMax`);
  }

  const core = rows.filter((c) => !c.isElective);
  const electives = rows.filter((c) => c.isElective);
  assert.equal(electives.length, expectedElectivesCount);

  const combinations = electives.length ? electives.map((el) => [...core, el]) : [core];
  for (const taken of combinations) {
    const totalCe = taken.reduce((sum, s) => sum + s.ceMax, 0);
    const totalSee = taken.reduce((sum, s) => sum + s.seeMax, 0);
    const totalMarks = taken.reduce((sum, s) => sum + s.totalMarks, 0);
    const lectureCredits = taken.reduce((sum, s) => sum + s.lectureCredits, 0);
    const practicalCredits = taken.reduce((sum, s) => sum + s.practicalCredits, 0);
    const totalCredits = taken.reduce((sum, s) => sum + s.credits, 0);

    assert.equal(totalCe, 275, `Sem ${semester} (${admissionBatch}) CE != 275`);
    assert.equal(totalSee, 275, `Sem ${semester} (${admissionBatch}) SEE != 275`);
    assert.equal(totalMarks, 550, `Sem ${semester} (${admissionBatch}) Total != 550`);
    assert.equal(lectureCredits, 16, `Sem ${semester} (${admissionBatch}) Lecture credits != 16`);
    assert.equal(practicalCredits, 6, `Sem ${semester} (${admissionBatch}) Practical credits != 6`);
    assert.equal(totalCredits, 22, `Sem ${semester} (${admissionBatch}) Total credits != 22`);
  }
}

test('Sem 1 (2025-26), Sem 2 and Sem 3 (2024-25) schemes satisfy CE/SEE 275, L16+P6, and profile rules', () => {
  const sem1 = COURSE_MASTER.filter((c) => c.semester === 1 && c.admissionBatch === '2025-26');
  const sem2 = COURSE_MASTER.filter((c) => c.semester === 2 && c.admissionBatch === '2024-25');
  const sem3 = COURSE_MASTER.filter((c) => c.semester === 3 && c.admissionBatch === '2024-25');

  assert.equal(sem1.length, 8);
  assert.equal(sem2.length, 8);
  assert.equal(sem3.length, 7);

  // Leave 2025-26 Sem 2 & Sem 3 empty until PDFs are provided.
  assert.equal(COURSE_MASTER.filter((c) => c.admissionBatch === '2025-26' && c.semester > 1).length, 0);

  const os = sem1.find((c) => c.code === 'U31F7OS');
  assert.equal(os.credits, 2);
  assert.equal(os.courseType, 'SEC');
  assert.equal(os.ceMax, 25);

  const sep = sem2.find((c) => c.code === 'U32E6SEP');
  assert.equal(sep.courseType, 'VAC');
  assert.equal(sep.ceMax, 25);

  // Sem 3: OOP, DFS, DBM all practical; LBG is compulsory (isElective = false).
  for (const code of ['U33A1OOP', 'U33A2DFS', 'U33A3DBM']) {
    const s = sem3.find((c) => c.code === code);
    assert.equal(s.hasPractical, true);
    assert.equal(s.lectureCredits, 2);
    assert.equal(s.practicalCredits, 2);
    assert.equal(s.lectureHours, 2);
    assert.equal(s.practicalHours, 4);
  }
  const lbg = sem3.find((c) => c.code === 'U33F7LBG');
  assert.equal(lbg.isElective, false);

  assertSemesterScheme(sem1, { admissionBatch: '2025-26', semester: 1, expectedElectivesCount: 2 });
  assertSemesterScheme(sem2, { admissionBatch: '2024-25', semester: 2, expectedElectivesCount: 2 });
  assertSemesterScheme(sem3, { admissionBatch: '2024-25', semester: 3, expectedElectivesCount: 0 });
});

function createFakeScoreClient(existingMarksRows = []) {
  const auditRows = [];
  let nextMarkId = 500;

  return {
    auditRows,
    async query(sql, params = []) {
      if (sql.includes('FROM class_allocations ca')) {
        return {
          rowCount: 1,
          rows: [
            {
              allocation_id: 1,
              academic_year_id: 2,
              term_id: 3,
              faculty_id: 2,
              subject_id: 1,
              division_id: 1,
              teaching_group_id: null,
              subject_code: 'U33A3DBM',
              subject_name: 'Database Management System',
              department_id: 1,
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
              program_code: 'BCA',
              program_name: 'BCA',
              division_name: 'III-A',
              division_admission_batch: null,
              teaching_group_code: null,
              teaching_group_type: null,
              sheet_id: null,
              subject_type: null,
              subject_total: null,
              sheet_status: null,
              edit_count: 0,
              submitted_at: null,
              sheet_updated_at: null,
            },
          ],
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
          rowCount: PROFILES.practical.components.length,
          rows: PROFILES.practical.components.map((c, idx) => ({ id: idx + 1, profile_code: 'practical', sort_order: idx + 1, ...c })),
        };
      }
      if (sql.includes('SELECT name FROM users')) {
        return { rowCount: 1, rows: [{ name: 'Nilesh B. Patel' }] };
      }
      if (sql.includes('FROM student_profiles sp')) {
        return {
          rowCount: 1,
          rows: [{ id: 7, roll_number: '24032211046', student_name: 'Mukesh (24032211046)', present_classes: 18, total_classes: 20 }],
        };
      }
      if (sql.includes('FROM student_subject_component_marks m')) {
        return { rowCount: existingMarksRows.length, rows: existingMarksRows };
      }
      if (sql.includes('INSERT INTO faculty_score_sheets')) {
        return { rowCount: 1, rows: [{ id: 99 }] };
      }
      if (sql.includes('INSERT INTO subject_ce_approvals')) {
        return { rowCount: 1, rows: [{ id: 501 }] };
      }
      if (sql.includes('UPDATE faculty_score_sheets') || sql.includes('INSERT INTO ce_approval_reviews')) {
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes('INSERT INTO student_subject_component_marks')) {
        nextMarkId += 1;
        return { rowCount: 1, rows: [{ id: nextMarkId }] };
      }
      if (sql.includes('INSERT INTO audit_logs')) {
        auditRows.push({
          actorUserId: params[0],
          actorRole: params[1],
          action: params[2],
          entityType: params[3],
          entityId: params[4],
          details: JSON.parse(params[5]),
        });
        return { rowCount: 1, rows: [] };
      }
      throw new Error(`Unexpected SQL in test client: ${sql}`);
    },
  };
}

test('COMPONENT_MARK_CHANGED audit rows record oldValue and newValue only for changed cells', async () => {
  const client = createFakeScoreClient([
    { student_profile_id: 7, component_key: 'assignment', raw_value: '3', updated_at: '2026-12-12T10:00:00Z', updated_by_name: 'Savan K. Patel' },
    { student_profile_id: 7, component_key: 'int1', raw_value: '18', updated_at: '2026-12-12T10:00:00Z', updated_by_name: 'Savan K. Patel' },
  ]);

  const res = await upsertScoreSheetAndEntries(
    client,
    2,
    1,
    {
      entries: [
        {
          studentProfileId: 7,
          // assignment changes '3' -> '5', int1 unchanged '18' -> '18', attendance enters null -> '0'
          marks: { assignment: '5', int1: '18', attendance: '0' },
        },
      ],
    },
    'DRAFT'
  );

  assert.equal(res.componentChangeCount, 2);
  assert.equal(client.auditRows.length, 2);

  const byKey = new Map(client.auditRows.map((r) => [r.details.componentKey, r]));
  const assignAudit = byKey.get('assignment');
  assert.ok(assignAudit);
  assert.equal(assignAudit.action, 'COMPONENT_MARK_CHANGED');
  assert.equal(assignAudit.entityType, 'student_subject_component_marks');
  assert.equal(assignAudit.details.oldValue, '3');
  assert.equal(assignAudit.details.newValue, '5');

  const attAudit = byKey.get('attendance');
  assert.ok(attAudit);
  assert.equal(attAudit.action, 'COMPONENT_MARK_CHANGED');
  assert.equal(attAudit.details.oldValue, null);
  assert.equal(attAudit.details.newValue, '0');
  assert.equal(byKey.has('int1'), false);
});

test('submitScoreSheet rejects with INCOMPLETE_SCORE_RECORD while any component is Pending', async (t) => {
  const client = createFakeScoreClient([
    { student_profile_id: 7, component_key: 'assignment', raw_value: '5', updated_at: '2026-12-12T10:00:00Z', updated_by_name: 'Nilesh' },
    { student_profile_id: 7, component_key: 'journal', raw_value: '5', updated_at: '2026-12-12T10:00:00Z', updated_by_name: 'Nilesh' },
    { student_profile_id: 7, component_key: 'practical', raw_value: '9', updated_at: '2026-12-12T10:00:00Z', updated_by_name: 'Nilesh' },
    { student_profile_id: 7, component_key: 'viva', raw_value: '5', updated_at: '2026-12-12T10:00:00Z', updated_by_name: 'Nilesh' },
    { student_profile_id: 7, component_key: 'int1', raw_value: '18', updated_at: '2026-12-12T10:00:00Z', updated_by_name: 'Nilesh' },
    { student_profile_id: 7, component_key: 'int2', raw_value: '19', updated_at: '2026-12-12T10:00:00Z', updated_by_name: 'Nilesh' },
    // attendance intentionally unentered (Pending)
  ]);

  const txMock = t.mock.method(db, 'withTransaction', async (fn) => fn(client));
  t.after(() => txMock.mock.restore());

  await assert.rejects(
    () => submitScoreSheet(2, 1, { entries: [] }),
    (err) => err.code === 'INCOMPLETE_SCORE_RECORD' && err.status === 400
  );
  assert.equal(client.auditRows.length, 0);
});

test('matchesBatch enforces batch matching when holder has admission_batch and keeps legacy when empty', () => {
  assert.equal(matchesBatch('2025-26', '2025-26'), true);
  assert.equal(matchesBatch('2025-26', '2024-25'), false);
  assert.equal(matchesBatch('2025-26', null), false);
  assert.equal(matchesBatch(null, '2024-25'), true);
  assert.equal(matchesBatch('', '2025-26'), true);
  assert.equal(matchesBatch(undefined, null), true);
});

function createFacultyScoreAuthHarness(t) {
  const now = () => new Date().toISOString();
  const subject = (id, code, name) => ({
    id,
    code,
    name,
    department_id: 1,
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
  });

  const state = {
    users: [
      { id: 19, name: 'Nilesh B. Patel', role: 'FACULTY' },
      { id: 20, name: 'Swati V. Patel', role: 'FACULTY' },
      { id: 21, name: 'Unassigned Faculty', role: 'FACULTY' },
      { id: 25, name: 'Mukesh Joshi', role: 'STUDENT' },
    ],
    subjects: [
      subject(1, 'U33A1OOP', 'Object Oriented Concepts and Programming'),
      subject(2, 'U33A2DFS', 'Data Structures and Files'),
    ],
    division: {
      id: 1,
      name: 'III-A',
      program_code: 'BCA',
      program_name: 'BCA',
      admission_batch: '2024-25',
    },
    term: {
      id: 3,
      term_type: 'ODD',
      is_active: true,
      academic_year_id: 2,
      academic_year_label: '2026-27',
    },
    student: {
      id: 7,
      user_id: 25,
      roll_number: '24032211046',
      division_id: 1,
      admission_batch: '2024-25',
      teaching_group_id: null,
    },
    allocations: [
      {
        id: 5,
        faculty_id: 19,
        subject_id: 1,
        division_id: 1,
        term_id: 3,
        teaching_group_id: null,
        role: 'PRIMARY',
        is_active: true,
        academic_year_id: 2,
      },
      {
        id: 6,
        faculty_id: 20,
        subject_id: 1,
        division_id: 1,
        term_id: 3,
        teaching_group_id: null,
        role: 'CO_TEACHER',
        is_active: true,
        academic_year_id: 2,
      },
      {
        id: 7,
        faculty_id: 19,
        subject_id: 2,
        division_id: 1,
        term_id: 3,
        teaching_group_id: null,
        role: 'PRIMARY',
        is_active: true,
        academic_year_id: 2,
      },
      {
        id: 8,
        faculty_id: 19,
        subject_id: 1,
        division_id: 1,
        term_id: 3,
        teaching_group_id: null,
        role: 'PRIMARY',
        is_active: false,
        academic_year_id: 2,
      },
    ],
    sheets: [],
    approvals: [],
    reviews: [],
    marks: [],
    audits: [],
    nextIds: { sheet: 10, approval: 10, review: 10, mark: 10 },
  };

  const findUser = (id) => state.users.find((user) => user.id === Number(id));
  const findSubject = (id) => state.subjects.find((row) => row.id === Number(id));
  const findSheet = (allocationId) =>
    state.sheets.find((sheet) => sheet.allocation_id === Number(allocationId));
  const findApprovalByScope = (subjectId, divisionId, termId) =>
    state.approvals.find(
      (approval) =>
        approval.subject_id === Number(subjectId) &&
        approval.division_id === Number(divisionId) &&
        approval.term_id === Number(termId)
    );

  const allocationRow = (alloc) => {
    const subjectRow = findSubject(alloc.subject_id);
    const sheet = findSheet(alloc.id);
    const approval = findApprovalByScope(alloc.subject_id, alloc.division_id, alloc.term_id);
    return {
      allocation_id: alloc.id,
      academic_year_id: alloc.academic_year_id,
      term_id: alloc.term_id,
      faculty_id: alloc.faculty_id,
      subject_id: alloc.subject_id,
      division_id: alloc.division_id,
      teaching_group_id: alloc.teaching_group_id,
      allocation_is_active: alloc.is_active,
      allocation_role: alloc.role,
      effective_from: null,
      effective_to: alloc.is_active ? null : '2026-11-30',
      term_type: state.term.term_type,
      term_is_active: state.term.is_active,
      term_academic_year_label: state.term.academic_year_label,
      subject_code: subjectRow.code,
      subject_name: subjectRow.name,
      department_id: subjectRow.department_id,
      semester: subjectRow.semester,
      credits: subjectRow.credits,
      is_elective: subjectRow.is_elective,
      course_type: subjectRow.course_type,
      lecture_credits: subjectRow.lecture_credits,
      practical_credits: subjectRow.practical_credits,
      lecture_hours: subjectRow.lecture_hours,
      practical_hours: subjectRow.practical_hours,
      has_practical: subjectRow.has_practical,
      ce_max: subjectRow.ce_max,
      see_max: subjectRow.see_max,
      total_marks: subjectRow.total_marks,
      admission_batch: subjectRow.admission_batch,
      source_document: subjectRow.source_document,
      program_code: state.division.program_code,
      program_name: state.division.program_name,
      division_name: state.division.name,
      division_admission_batch: state.division.admission_batch,
      teaching_group_code: null,
      teaching_group_type: null,
      sheet_id: sheet?.id || null,
      subject_type: sheet?.subject_type || 'practical',
      subject_total: sheet?.subject_total || subjectRow.total_marks,
      sheet_status: sheet?.status || null,
      edit_count: sheet?.edit_count || 0,
      submitted_at: sheet?.submitted_at || null,
      sheet_updated_at: sheet?.updated_at || null,
      approval_id: approval?.id || null,
      approval_status: approval?.status || null,
      approval_return_reason: approval?.return_reason || null,
      approval_reviewed_at: approval?.reviewed_at || null,
      approval_submitted_at: approval?.submitted_at || null,
      approval_reviewed_by_name: approval?.reviewed_by
        ? findUser(approval.reviewed_by)?.name || null
        : null,
      status: approval?.status || sheet?.status || 'DRAFT',
      student_count: 1,
    };
  };

  const runSql = async (sql, params = []) => {
    if (sql.includes('FROM assessment_profiles')) {
      return {
        rowCount: 1,
        rows: [
          {
            code: 'practical',
            label: 'Practical (100 marks · CE 50)',
            has_practical: true,
            subject_total: 100,
            ce_max: 50,
          },
        ],
      };
    }
    if (sql.includes('FROM assessment_components')) {
      return {
        rowCount: PROFILES.practical.components.length,
        rows: PROFILES.practical.components.map((component, index) => ({
          id: index + 1,
          profile_code: 'practical',
          sort_order: index + 1,
          ...component,
        })),
      };
    }
    if (
      sql.includes('FROM class_allocations ca') &&
      sql.includes('WHERE ca.id = $1 AND ca.faculty_id = $2')
    ) {
      const alloc = state.allocations.find(
        (row) => row.id === Number(params[0]) && row.faculty_id === Number(params[1])
      );
      return alloc ? { rowCount: 1, rows: [allocationRow(alloc)] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('FROM class_allocations ca') && sql.includes('WHERE ca.faculty_id = $1')) {
      const rows = state.allocations
        .filter((row) => row.faculty_id === Number(params[0]))
        .filter((row) => row.is_active || findSheet(row.id))
        .sort(
          (a, b) => Number(b.is_active) - Number(a.is_active) || a.subject_id - b.subject_id
        )
        .map(allocationRow);
      return { rowCount: rows.length, rows };
    }
    if (sql.includes('SELECT name FROM users WHERE id = $1')) {
      const user = findUser(params[0]);
      return user ? { rowCount: 1, rows: [{ name: user.name }] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('FROM student_profiles sp') && sql.includes('LEFT JOIN attendance_records ar')) {
      const student = state.student;
      const user = findUser(student.user_id);
      return {
        rowCount: 1,
        rows: [
          {
            id: student.id,
            student_profile_id: student.id,
            roll_number: student.roll_number,
            student_name: user.name,
            present_classes: 18,
            total_classes: 20,
          },
        ],
      };
    }
    if (sql.includes('FROM student_subject_component_marks m')) {
      const subjectId = Number(params[0]);
      const studentIds = Array.isArray(params[1]) ? params[1].map(Number) : [];
      const rows = state.marks
        .filter(
          (mark) => mark.subject_id === subjectId && studentIds.includes(mark.student_profile_id)
        )
        .map((mark) => ({
          ...mark,
          updated_by_name: findUser(mark.updated_by)?.name || 'Faculty',
        }));
      return { rowCount: rows.length, rows };
    }
    if (sql.includes('INSERT INTO faculty_score_sheets')) {
      const [
        departmentId,
        allocationId,
        academicYearId,
        subjectId,
        divisionId,
        teachingGroupId,
        facultyId,
        subjectType,
        subjectTotal,
        status,
        submittedAt,
        submittedBy,
      ] = params;
      let sheet = findSheet(allocationId);
      if (!sheet) {
        sheet = {
          id: ++state.nextIds.sheet,
          department_id: departmentId,
          allocation_id: Number(allocationId),
          academic_year_id: academicYearId,
          subject_id: Number(subjectId),
          division_id: Number(divisionId),
          teaching_group_id: teachingGroupId,
          faculty_id: Number(facultyId),
          subject_type: subjectType,
          subject_total: subjectTotal,
          status,
          submitted_at: submittedAt,
          submitted_by: submittedBy,
          edit_count: 0,
          updated_at: now(),
        };
        state.sheets.push(sheet);
      } else {
        Object.assign(sheet, {
          status,
          submitted_at: submittedAt || sheet.submitted_at,
          submitted_by: submittedBy || sheet.submitted_by,
          updated_at: now(),
        });
      }
      return { rowCount: 1, rows: [{ id: sheet.id }] };
    }
    if (sql.includes('INSERT INTO student_subject_component_marks')) {
      const [
        studentProfileId,
        subjectId,
        academicYearId,
        key,
        value,
        updatedBy,
        sourceAllocationId,
      ] = params;
      let mark = state.marks.find(
        (row) =>
          row.student_profile_id === Number(studentProfileId) &&
          row.subject_id === Number(subjectId) &&
          row.component_key === key
      );
      if (!mark) {
        mark = {
          id: ++state.nextIds.mark,
          student_profile_id: Number(studentProfileId),
          subject_id: Number(subjectId),
          academic_year_id: academicYearId,
          component_key: key,
          raw_value: value,
          updated_by: Number(updatedBy),
          source_allocation_id: Number(sourceAllocationId),
          updated_at: now(),
        };
        state.marks.push(mark);
      } else {
        Object.assign(mark, {
          raw_value: value,
          updated_by: Number(updatedBy),
          source_allocation_id: Number(sourceAllocationId),
          updated_at: now(),
        });
      }
      return { rowCount: 1, rows: [{ id: mark.id }] };
    }
    if (sql.includes('INSERT INTO subject_ce_approvals')) {
      const [
        departmentId,
        academicYearId,
        termId,
        subjectId,
        divisionId,
        status,
        submittedBy,
        submittedAt,
      ] = params;
      let approval = findApprovalByScope(subjectId, divisionId, termId);
      if (!approval) {
        approval = {
          id: ++state.nextIds.approval,
          department_id: departmentId,
          academic_year_id: academicYearId,
          term_id: Number(termId),
          subject_id: Number(subjectId),
          division_id: Number(divisionId),
          status,
          return_reason: null,
          submitted_by: submittedBy,
          submitted_at: submittedAt,
          reviewed_by: null,
          reviewed_at: null,
        };
        state.approvals.push(approval);
      } else {
        approval.status = status;
        if (status === 'SUBMITTED') approval.return_reason = null;
        approval.submitted_by = submittedBy || approval.submitted_by;
        approval.submitted_at = submittedAt || approval.submitted_at;
      }
      return { rowCount: 1, rows: [{ id: approval.id }] };
    }
    if (sql.includes('UPDATE faculty_score_sheets fss')) {
      const [approvalId, status, submittedAt, submittedBy, subjectId, divisionId, termId] = params;
      for (const sheet of state.sheets) {
        const alloc = state.allocations.find((row) => row.id === sheet.allocation_id);
        if (
          sheet.subject_id === Number(subjectId) &&
          sheet.division_id === Number(divisionId) &&
          (alloc.term_id === null || alloc.term_id === Number(termId))
        ) {
          sheet.ce_approval_id = approvalId;
          if (status === 'SUBMITTED') {
            sheet.status = 'SUBMITTED';
            sheet.submitted_at = sheet.submitted_at || submittedAt;
            sheet.submitted_by = sheet.submitted_by || submittedBy;
          }
        }
      }
      return { rowCount: 1, rows: [] };
    }
    if (sql.includes('INSERT INTO ce_approval_reviews')) {
      state.reviews.push({
        id: ++state.nextIds.review,
        approval_id: Number(params[0]),
        action: 'SUBMITTED',
        from_status: params[1],
        to_status: 'SUBMITTED',
        actor_user_id: Number(params[2]),
        reason: null,
        created_at: now(),
      });
      return { rowCount: 1, rows: [] };
    }
    if (sql.includes('FROM ce_approval_reviews r')) {
      const rows = state.reviews
        .filter((review) => review.approval_id === Number(params[0]))
        .map((review) => ({
          ...review,
          actor_name: findUser(review.actor_user_id)?.name || 'Faculty',
        }));
      return { rowCount: rows.length, rows };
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
    throw new Error(`Unexpected SQL in faculty score authorization test: ${sql}`);
  };

  const queryMock = t.mock.method(db, 'query', runSql);
  const transactionMock = t.mock.method(db, 'withTransaction', async (fn) => fn({ query: runSql }));
  t.after(() => {
    queryMock.mock.restore();
    transactionMock.mock.restore();
  });

  return state;
}

test('marks authorization: non-owners get 403 and ended allocations stay read-only', async (t) => {
  const state = createFacultyScoreAuthHarness(t);
  const forbidden = (err) => err.status === 403 && err.code === 'FORBIDDEN';

  await assert.rejects(() => getScoreSheetDetail(21, 5), forbidden);
  await assert.rejects(() => saveScoreDraft(21, 5, { entries: [] }), forbidden);
  await assert.rejects(() => saveAndNotifyScoreDraft(21, 5, { entries: [] }), forbidden);
  await assert.rejects(() => submitScoreSheet(21, 5, { entries: [] }), forbidden);

  // Same department and semester, but allocation 5 belongs to faculty 19, not co-teacher 20.
  await assert.rejects(() => getScoreSheetDetail(20, 5), forbidden);
  await assert.rejects(() => saveScoreDraft(20, 5, { entries: [] }), forbidden);
  await assert.rejects(() => submitScoreSheet(20, 5, { entries: [] }), forbidden);

  assert.equal(state.sheets.length, 0);
  assert.equal(state.marks.length, 0);
  assert.equal(state.audits.length, 0);

  state.sheets.push({
    id: 99,
    department_id: 1,
    allocation_id: 8,
    academic_year_id: 2,
    subject_id: 1,
    division_id: 1,
    teaching_group_id: null,
    faculty_id: 19,
    subject_type: 'practical',
    subject_total: 100,
    status: 'DRAFT',
    submitted_at: null,
    submitted_by: null,
    edit_count: 0,
    updated_at: '2026-12-12T10:00:00Z',
  });
  state.marks.push({
    id: 90,
    student_profile_id: 7,
    subject_id: 1,
    academic_year_id: 2,
    component_key: 'assignment',
    raw_value: '4',
    updated_by: 19,
    source_allocation_id: 8,
    updated_at: '2026-12-12T10:00:00Z',
  });

  const ended = await getScoreSheetDetail(19, 8);
  assert.equal(ended.subject.allocationId, 8);
  assert.equal(ended.subject.isActive, false);
  assert.equal(ended.subject.readOnly, true);
  assert.equal(ended.subject.status, 'DRAFT');
  assert.equal(ended.students[0].marks.assignment, '4');

  const before = {
    sheets: state.sheets.length,
    marks: state.marks.length,
    audits: state.audits.length,
  };

  await assert.rejects(
    () => saveScoreDraft(19, 8, { entries: [{ studentProfileId: 7, marks: { assignment: '5' } }] }),
    (err) => err.status === 409 && err.code === 'ALLOCATION_ENDED'
  );
  await assert.rejects(
    () => saveAndNotifyScoreDraft(19, 8, { entries: [] }),
    (err) => err.status === 409 && err.code === 'ALLOCATION_ENDED'
  );
  await assert.rejects(
    () => submitScoreSheet(19, 8, { entries: [] }),
    (err) => err.status === 409 && err.code === 'ALLOCATION_ENDED'
  );

  assert.deepEqual(
    {
      sheets: state.sheets.length,
      marks: state.marks.length,
      audits: state.audits.length,
    },
    before
  );
});

test('multi-subject faculty sees both active subjects and approvals stay independent', async (t) => {
  const state = createFacultyScoreAuthHarness(t);

  const listed = await listAssignedScoreSubjects(19);
  const byAllocation = new Map(listed.subjects.map((row) => [row.allocationId, row]));
  assert.equal(listed.subjects.length, 2);
  assert.deepEqual(
    listed.subjects.map((row) => row.allocationId).sort((a, b) => a - b),
    [5, 7]
  );
  assert.equal(byAllocation.get(5).code, 'U33A1OOP');
  assert.equal(byAllocation.get(7).code, 'U33A2DFS');
  assert.equal(byAllocation.get(5).isActive, true);
  assert.equal(byAllocation.get(7).isActive, true);

  const draftOne = await saveScoreDraft(19, 5, {
    entries: [
      {
        studentProfileId: 7,
        marks: {
          assignment: '5',
          journal: '5',
          practical: '9',
          viva: '5',
          int1: '18',
          int2: '19',
          attendance: '4',
        },
      },
    ],
  });
  assert.equal(draftOne.subject.status, 'DRAFT');
  assert.ok(draftOne.subject.approvalId);
  assert.equal(state.approvals.find((approval) => approval.subject_id === 1).status, 'DRAFT');
  assert.equal(state.approvals.some((approval) => approval.subject_id === 2), false);

  const submittedOne = await submitScoreSheet(19, 5, { entries: [] });
  assert.equal(submittedOne.subject.status, 'SUBMITTED');
  assert.equal(state.approvals.find((approval) => approval.subject_id === 1).status, 'SUBMITTED');
  assert.equal(state.approvals.some((approval) => approval.subject_id === 2), false);

  const draftTwo = await saveScoreDraft(19, 7, {
    entries: [{ studentProfileId: 7, marks: { assignment: '2' } }],
  });
  assert.equal(draftTwo.subject.status, 'DRAFT');
  assert.equal(state.approvals.find((approval) => approval.subject_id === 1).status, 'SUBMITTED');
  assert.equal(state.approvals.find((approval) => approval.subject_id === 2).status, 'DRAFT');
  assert.equal(
    state.marks.find((mark) => mark.subject_id === 1 && mark.component_key === 'assignment')
      .raw_value,
    '5'
  );
  assert.equal(
    state.marks.find((mark) => mark.subject_id === 2 && mark.component_key === 'assignment').raw_value,
    '2'
  );

  const submittedTwo = await submitScoreSheet(19, 7, {
    entries: [
      {
        studentProfileId: 7,
        marks: {
          assignment: '2',
          journal: '4',
          practical: '8',
          viva: '3',
          int1: '16',
          int2: '17',
          attendance: '4',
        },
      },
    ],
  });
  assert.equal(submittedTwo.subject.status, 'SUBMITTED');
  assert.equal(state.approvals.find((approval) => approval.subject_id === 1).status, 'SUBMITTED');
  assert.equal(state.approvals.find((approval) => approval.subject_id === 2).status, 'SUBMITTED');
  assert.equal(state.approvals.length, 2);
  // Subject 2 writes never touched subject 1's already-submitted approval or sheet.
  assert.equal(state.sheets.find((sheet) => sheet.allocation_id === 5).status, 'SUBMITTED');
  assert.equal(state.sheets.find((sheet) => sheet.allocation_id === 7).status, 'SUBMITTED');
});

test('co-teacher can enter marks while an unassigned faculty member gets 403', async (t) => {
  const state = createFacultyScoreAuthHarness(t);

  const coTeacherDraft = await saveScoreDraft(20, 6, {
    entries: [
      {
        studentProfileId: 7,
        marks: {
          assignment: '4',
          journal: '4',
          practical: '8',
          viva: '4',
          int1: '17',
          int2: '18',
          attendance: '3',
        },
      },
    ],
  });
  assert.equal(coTeacherDraft.subject.allocationId, 6);
  assert.equal(coTeacherDraft.subject.role, 'CO_TEACHER');
  assert.equal(coTeacherDraft.subject.status, 'DRAFT');
  assert.equal(
    state.marks.filter((mark) => mark.subject_id === 1 && mark.updated_by === 20).length,
    7
  );

  const coTeacherSubmitted = await submitScoreSheet(20, 6, { entries: [] });
  assert.equal(coTeacherSubmitted.subject.allocationId, 6);
  assert.equal(coTeacherSubmitted.subject.role, 'CO_TEACHER');
  assert.equal(coTeacherSubmitted.subject.status, 'SUBMITTED');
  assert.equal(state.approvals.find((approval) => approval.subject_id === 1).status, 'SUBMITTED');

  const forbidden = (err) => err.status === 403 && err.code === 'FORBIDDEN';
  await assert.rejects(() => getScoreSheetDetail(21, 6), forbidden);
  await assert.rejects(() => saveScoreDraft(21, 6, { entries: [] }), forbidden);
  await assert.rejects(() => submitScoreSheet(21, 6, { entries: [] }), forbidden);
});

function runFacultyScoreRoute({
  method,
  path,
  userId,
  role = 'FACULTY',
  permissions = ['scores:manage'],
  body = {},
  dbQuery,
}) {
  const prevSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-access-secret-key-for-faculty-score-32chars';
  const token = jwt.sign(
    { sub: userId, role, name: 'Faculty User', email: 'faculty@college.edu.in' },
    process.env.JWT_SECRET,
    { expiresIn: '5m' }
  );

  const originalQuery = db.query;
  const originalTransaction = db.withTransaction;

  db.query = async (sql, params) => {
    if (sql.includes('FROM users u') && sql.includes('JOIN roles r')) {
      return {
        rowCount: 1,
        rows: [
          {
            id: userId,
            name: 'Faculty User',
            email: 'faculty@college.edu.in',
            is_active: true,
            role_id: 3,
            role,
            role_name: role,
            permissions,
          },
        ],
      };
    }
    return dbQuery(sql, params);
  };
  db.withTransaction = async (fn) => fn({ query: dbQuery });

  const clean = () => {
    db.query = originalQuery;
    db.withTransaction = originalTransaction;
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
  };

  return new Promise((resolve) => {
    const req = {
      method: method.toUpperCase(),
      url: path,
      originalUrl: `/api/faculty${path}`,
      headers: { authorization: `Bearer ${token}` },
      params: {},
      query: {},
      body,
      ip: '127.0.0.1',
    };
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        clean();
        resolve({ status: this.statusCode, body: payload });
      },
    };
    facultyRouter.handle(req, res, (err) => {
      clean();
      resolve({
        status: err?.status || 500,
        code: err?.code || null,
        message: err?.message || '',
      });
    });
  });
}

test('faculty score routes pass the authenticated user id into the ownership check', async () => {
  const allocationQueries = [];
  const dbQuery = async (sql, params) => {
    if (
      sql.includes('FROM class_allocations ca') &&
      sql.includes('WHERE ca.id = $1 AND ca.faculty_id = $2')
    ) {
      allocationQueries.push({ sql, params });
      return { rowCount: 0, rows: [] };
    }
    return { rowCount: 0, rows: [] };
  };

  for (const [method, path, body] of [
    ['GET', '/scores/5', {}],
    ['PUT', '/scores/5/draft', { entries: [] }],
    ['POST', '/scores/5/submit', { entries: [] }],
  ]) {
    const outcome = await runFacultyScoreRoute({ method, path, userId: 21, body, dbQuery });
    assert.equal(outcome.status, 403, `${method} ${path} should return 403`);
    assert.equal(outcome.code, 'FORBIDDEN', `${method} ${path} should return FORBIDDEN`);
  }

  assert.equal(allocationQueries.length, 3);
  for (const query of allocationQueries) {
    assert.equal(query.params[0], 5);
    assert.equal(query.params[1], 21);
    assert.match(query.sql, /ca\.faculty_id = \$2/);
  }

  const hodOutcome = await runFacultyScoreRoute({
    method: 'GET',
    path: '/scores/5',
    userId: 17,
    role: 'HOD',
    dbQuery,
  });
  assert.equal(hodOutcome.status, 403);
  assert.equal(hodOutcome.code, 'FORBIDDEN');
  assert.equal(allocationQueries.length, 3);
});
