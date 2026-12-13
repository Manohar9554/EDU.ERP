const assert = require('node:assert/strict');
const test = require('node:test');
const db = require('../config/db');
const { matchesBatch } = require('../utils/batchScope');
const { COURSE_MASTER } = require('../db/seeds/masterData');
const {
  resolveProfileCode,
  validateProfileConfig,
  validateProfileAgainstSubject,
  attendanceMarksFromSlabs,
  extractInputFields,
  evaluateProfileScore,
  isInvalidCell,
  normalizeScoreValue,
  upsertScoreSheetAndEntries,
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
