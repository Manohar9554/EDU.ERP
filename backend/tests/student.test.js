const assert = require('node:assert/strict');
const test = require('node:test');
const { summarizeCourses, parseSemester } = require('../services/studentService');

test('summarizeCourses computes SGPA from credit points', () => {
  const summary = summarizeCourses([
    { gradePoint: 9, grade: 'A+', credits: 4, creditPoints: 36 },
    { gradePoint: 8, grade: 'A', credits: 4, creditPoints: 32 },
    { gradePoint: 7, grade: 'B+', credits: 2, creditPoints: 14 },
  ]);

  assert.equal(summary.creditsOffered, 10);
  assert.equal(summary.creditsEarned, 10);
  assert.equal(summary.creditPoints, 82);
  assert.equal(summary.sgpa, 8.2);
  assert.equal(summary.backlog, 0);
});

test('summarizeCourses keeps failed courses in the backlog and withholds their credits', () => {
  const summary = summarizeCourses([
    { gradePoint: 9, grade: 'A+', credits: 4, creditPoints: 36 },
    { gradePoint: 0, grade: 'F', credits: 4, creditPoints: 0 },
  ]);

  assert.equal(summary.creditsOffered, 8);
  assert.equal(summary.creditsEarned, 4);
  assert.equal(summary.backlog, 1);
  assert.equal(summary.sgpa, 4.5);
});

test('parseSemester extracts valid semester numbers only', () => {
  assert.equal(parseSemester('Semester 3'), 3);
  assert.equal(parseSemester('2'), 2);
  assert.equal(parseSemester('Semester 13'), null);
  assert.equal(parseSemester('all'), null);
  assert.equal(parseSemester(null), null);
});
