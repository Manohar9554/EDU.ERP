const assert = require('node:assert/strict');
const test = require('node:test');
const {
  activeFieldsFor,
  buildMarksSignature,
  calcSubjectBreakdown,
  formatMarksNotificationTitle,
  detectChangedComponentsForStudent,
} = require('../services/notificationService');

test('detectChangedComponentsForStudent detects only newly entered or changed component marks', () => {
  const keys = activeFieldsFor('theory', 100).map((f) => f.k);
  const firstRun = detectChangedComponentsForStudent({}, { assignment: '4', viva: '', mcq: '' }, keys);
  assert.deepEqual(firstRun, ['assignment']);

  const secondRun = detectChangedComponentsForStudent(
    { assignment: '4', viva: '', mcq: '' },
    { assignment: '4', viva: '5', mcq: '8' },
    keys
  );
  assert.deepEqual(secondRun, ['viva', 'mcq']);
});

test('formatMarksNotificationTitle produces concise single-subject headlines', () => {
  assert.equal(formatMarksNotificationTitle(['assignment'], false), 'Assignment marks updated');
  assert.equal(formatMarksNotificationTitle(['assignment', 'viva'], true), 'Assignment & Viva marks submitted');
  assert.equal(
    formatMarksNotificationTitle(['assignment', 'viva', 'mcq'], false),
    'Assignment, Viva & 1 more updated'
  );
});

test('calcSubjectBreakdown computes single-subject internal total accurately', () => {
  const fields = activeFieldsFor('practical', 100);
  const calc = calcSubjectBreakdown(
    { assignment: '4', viva: '5', journal: '5', practical: '9', int1: '12', int2: '16' },
    fields,
    82
  );
  assert.equal(calc.best, 16);
  assert.equal(calc.am, 4);
  assert.equal(calc.internalMax, 50);
  assert.equal(calc.total, 43);
});

test('buildMarksSignature is deterministic and sensitive to component value edits', () => {
  const keys = activeFieldsFor('theory', 50).map((f) => f.k);
  const sigA = buildMarksSignature({ assignment: '5', viva: '5', int1: '5' }, keys);
  const sigB = buildMarksSignature({ assignment: '5', viva: '5', int1: '5', mcq: '' }, keys);
  const sigC = buildMarksSignature({ assignment: '4', viva: '5', int1: '5' }, keys);
  assert.equal(sigA, sigB);
  assert.notEqual(sigA, sigC);
});
