const assert = require('node:assert/strict');
const test = require('node:test');
const {
  attendanceMarksFromPct,
  fieldsFor,
  isInvalidCell,
  calcInternalScore,
  normalizeScoreValue,
} = require('../services/facultyScoreService');

test('attendanceMarksFromPct applies exact college slab boundaries', () => {
  assert.equal(attendanceMarksFromPct(92), 5);
  assert.equal(attendanceMarksFromPct(85), 4);
  assert.equal(attendanceMarksFromPct(78), 3);
  assert.equal(attendanceMarksFromPct(68), 2);
  assert.equal(attendanceMarksFromPct(50), 1);
  assert.equal(attendanceMarksFromPct(49), 0);
});

test('fieldsFor toggles MCQ only for 100-mark theory and adds Journal/Practical for practicals', () => {
  const theory100 = fieldsFor('theory', 100);
  assert.equal(theory100.some((f) => f.k === 'mcq' && f.max === 10), true);
  assert.equal(theory100.some((f) => f.k === 'journal'), false);

  const theory50 = fieldsFor('theory', 50);
  assert.equal(theory50.some((f) => f.k === 'mcq'), false);

  const practical = fieldsFor('practical', 100);
  assert.equal(practical.some((f) => f.k === 'journal' && f.max === 5), true);
  assert.equal(practical.some((f) => f.k === 'practical' && f.max === 10), true);
});

test('calcInternalScore picks best of two internals and sums valid components with attendance marks', () => {
  const fields = fieldsFor('theory', 100);
  const res = calcInternalScore(
    { assignment: '4', viva: '5', mcq: '8', int1: '14', int2: '18' },
    fields,
    92
  );
  assert.equal(res.best, 18);
  assert.equal(res.am, 5);
  assert.equal(res.internalMax, 45);
  assert.equal(res.total, 4 + 5 + 8 + 18 + 5);

  const withInvalid = calcInternalScore(
    { assignment: '9', viva: 'AB', mcq: '7', int1: '15', int2: 'AB' },
    fields,
    78
  );
  assert.equal(isInvalidCell('9', 5), true);
  assert.equal(withInvalid.total, 0 + 0 + 7 + 15 + 3);
  assert.equal(normalizeScoreValue('a'), 'AB');
});
