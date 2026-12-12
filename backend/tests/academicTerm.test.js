const assert = require('node:assert/strict');
const test = require('node:test');
const {
  assertSemesterMatchesTerm,
  buildAllocationOrder,
  computeTermWorkload,
  groupSubjectsByBatch,
  resolveAllocationSort,
  semestersForTerm,
  subjectsForDivision,
  termTypeFromSemester,
} = require('../utils/academicTerm');
const { assertWorkloadCap, computeWorkloadProjection } = require('../services/hodAssignmentService');

test('semester parity derives ODD for 1/3/5/7 and EVEN for 2/4/6/8', () => {
  assert.equal(termTypeFromSemester(1), 'ODD');
  assert.equal(termTypeFromSemester(2), 'EVEN');
  assert.equal(termTypeFromSemester(3), 'ODD');
  assert.equal(termTypeFromSemester(8), 'EVEN');
  assert.deepEqual(semestersForTerm('ODD'), [1, 3, 5, 7]);
  assert.deepEqual(semestersForTerm('EVEN'), [2, 4, 6, 8]);
});

test('assertSemesterMatchesTerm rejects a parity mismatch with the semester message', () => {
  assert.equal(assertSemesterMatchesTerm(3, 'ODD'), 'ODD');
  assert.throws(
    () => assertSemesterMatchesTerm(3, 'EVEN'),
    (err) => err.status === 400 && err.message === 'Semester 3 is an Odd-term semester.'
  );
  assert.throws(
    () => assertSemesterMatchesTerm(4, 'ODD'),
    (err) => err.status === 400 && err.message === 'Semester 4 is an Even-term semester.'
  );
});

test('allocation sorting accepts only whitelisted keys and orders', () => {
  assert.equal(resolveAllocationSort('subject_code', 'desc').column, 's.code');
  assert.match(buildAllocationOrder('semester', 'asc'), /ORDER BY d\.semester ASC/);

  assert.throws(
    () => resolveAllocationSort('weekly_hours; DROP TABLE users', 'asc'),
    (err) => err.status === 400 && err.code === 'INVALID_SORT'
  );
  assert.throws(
    () => resolveAllocationSort('semester', 'sideways'),
    (err) => err.status === 400 && err.code === 'INVALID_ORDER'
  );
});

test('workload cap is enforced per term rather than across the academic year', () => {
  const allocations = [
    { termId: 10, weeklyHours: 12 },
    { termId: 10, weeklyHours: 4 },
    { termId: 11, weeklyHours: 18 },
  ];

  assert.equal(computeTermWorkload(allocations, 10), 16);
  assert.equal(computeTermWorkload(allocations, 11), 18);

  const sameTerm = computeWorkloadProjection(computeTermWorkload(allocations, 10), 4, 18);
  assert.equal(sameTerm.projectedHours, 20);
  assert.equal(sameTerm.overload, true);

  const otherTerm = computeWorkloadProjection(computeTermWorkload(allocations, 11), 4, 18);
  assert.equal(otherTerm.projectedHours, 22);
  assert.equal(otherTerm.overload, true);

  const freshTerm = computeWorkloadProjection(computeTermWorkload(allocations, 12), 4, 18);
  assert.equal(freshTerm.projectedHours, 4);
  assert.equal(freshTerm.overload, false);

  assert.doesNotThrow(() =>
    assertWorkloadCap(
      { projectedHours: 18, maxWeeklyHours: 18, overload: false },
      'Nilesh B. Patel',
      'Odd term'
    )
  );
  assert.throws(
    () =>
      assertWorkloadCap(
        { projectedHours: 20, maxWeeklyHours: 18, overload: true },
        'Nilesh B. Patel',
        'Odd term'
      ),
    (err) =>
      err.status === 409 &&
      err.code === 'WORKLOAD_CAP_EXCEEDED' &&
      /20\/18 weekly hours in the Odd term/.test(err.message)
  );
});

test('subject batches never mix and divisions with a batch only receive that batch', () => {
  const subjects = [
    { id: 1, code: 'A101', admissionBatch: '2024-25' },
    { id: 2, code: 'A102', admissionBatch: '2024-25' },
    { id: 3, code: 'B101', admissionBatch: '2025-26' },
    { id: 4, code: 'C101', admissionBatch: null },
  ];

  const groups = groupSubjectsByBatch(subjects);
  assert.deepEqual(
    groups.map((group) => group.key),
    ['2024-25', '2025-26', 'UNASSIGNED']
  );
  assert.deepEqual(groups[0].subjects.map((s) => s.id), [1, 2]);
  assert.deepEqual(groups[1].subjects.map((s) => s.id), [3]);
  assert.equal(groups[2].label, 'Unassigned batch');

  const scoped = subjectsForDivision(subjects, { admissionBatch: '2024-25' });
  assert.equal(scoped.length, 1);
  assert.deepEqual(scoped[0].subjects.map((s) => s.id), [1, 2]);

  const unbatchedDivision = subjectsForDivision(subjects, { admissionBatch: null });
  assert.equal(unbatchedDivision.length, 3);
});
