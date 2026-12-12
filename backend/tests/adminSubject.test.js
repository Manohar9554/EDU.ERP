const assert = require('node:assert/strict');
const test = require('node:test');
const db = require('../config/db');
const {
  createSubject,
  normalizeSubjectScheme,
  updateSubject,
} = require('../services/adminService');

test('normalizeSubjectScheme supports all three Ganpat exam pattern presets and course types', () => {
  const th50 = normalizeSubjectScheme({
    examPattern: 'theory-50',
    courseType: 'AEC',
    admissionBatch: ' 2025-26 ',
  });
  assert.deepEqual(th50, {
    courseType: 'AEC',
    credits: 2,
    lectureCredits: 2,
    practicalCredits: 0,
    lectureHours: 2,
    practicalHours: 0,
    hasPractical: false,
    ceMax: 25,
    seeMax: 25,
    totalMarks: 50,
    profileCode: 'theory-50',
    admissionBatch: '2025-26',
    sourceDocument: null,
  });

  const th100 = normalizeSubjectScheme({
    examPattern: 'theory-100',
    courseType: 'MINOR',
    admissionBatch: '2024-25',
  });
  assert.deepEqual(th100, {
    courseType: 'MINOR',
    credits: 4,
    lectureCredits: 4,
    practicalCredits: 0,
    lectureHours: 4,
    practicalHours: 0,
    hasPractical: false,
    ceMax: 50,
    seeMax: 50,
    totalMarks: 100,
    profileCode: 'theory-100',
    admissionBatch: '2024-25',
    sourceDocument: null,
  });

  const prac = normalizeSubjectScheme({
    examPattern: 'practical',
    courseType: 'MAJOR',
    admissionBatch: '2025-26',
  });
  assert.deepEqual(prac, {
    courseType: 'MAJOR',
    credits: 4,
    lectureCredits: 2,
    practicalCredits: 2,
    lectureHours: 2,
    practicalHours: 4,
    hasPractical: true,
    ceMax: 50,
    seeMax: 50,
    totalMarks: 100,
    profileCode: 'practical',
    admissionBatch: '2025-26',
    sourceDocument: null,
  });
});

test('normalizeSubjectScheme auto-derives profile from Ganpat credit rules when examPattern is auto or omitted', () => {
  const sec2 = normalizeSubjectScheme({
    examPattern: 'auto',
    courseType: 'SEC',
    lectureCredits: 2,
    practicalCredits: 0,
  });
  assert.equal(sec2.profileCode, 'theory-50');
  assert.equal(sec2.ceMax, 25);
  assert.equal(sec2.seeMax, 25);
  assert.equal(sec2.totalMarks, 50);

  const idc4 = normalizeSubjectScheme({
    courseType: 'IDC',
    lectureCredits: 4,
    practicalCredits: 0,
  });
  assert.equal(idc4.profileCode, 'theory-100');
  assert.equal(idc4.ceMax, 50);
  assert.equal(idc4.totalMarks, 100);

  const vacPrac = normalizeSubjectScheme({
    courseType: 'VAC',
    lectureCredits: 2,
    practicalCredits: 2,
  });
  assert.equal(vacPrac.profileCode, 'practical');
  assert.equal(vacPrac.hasPractical, true);
  assert.equal(vacPrac.practicalHours, 4);
});

test('normalizeSubjectScheme rejects mismatched credits, invalid courseType, and mismatched CE/SEE sums', () => {
  assert.throws(
    () => normalizeSubjectScheme({ courseType: 'UNKNOWN', examPattern: 'theory-50' }),
    (err) => err.status === 400 && err.code === 'VALIDATION_ERROR'
  );

  assert.throws(
    () => normalizeSubjectScheme({ examPattern: 'theory-50', lectureCredits: 2, practicalCredits: 2 }),
    (err) => err.status === 400 && err.code === 'INVALID_SUBJECT_SCHEME'
  );

  assert.throws(
    () => normalizeSubjectScheme({ examPattern: 'practical', lectureCredits: 4, practicalCredits: 0 }),
    (err) => err.status === 400 && err.code === 'INVALID_SUBJECT_SCHEME'
  );

  assert.throws(
    () => normalizeSubjectScheme({ examPattern: 'theory-50', ceMax: 50, seeMax: 50, totalMarks: 100 }),
    (err) => err.status === 400 && err.code === 'INVALID_SUBJECT_SCHEME'
  );

  assert.throws(
    () => normalizeSubjectScheme({ examPattern: 'theory-100', lectureCredits: 4, practicalCredits: 0, credits: 2 }),
    (err) => err.status === 400 && err.code === 'VALIDATION_ERROR'
  );
});

test('createSubject and updateSubject persist scheme metadata, batch, and handle duplicate codes cleanly', async () => {
  const originalWithTx = db.withTransaction;
  const capturedQueries = [];
  const actor = { id: 1, role: 'SUPER_ADMIN', ipAddress: '127.0.0.1' };

  db.withTransaction = async (fn) => {
    const client = {
      async query(sql, params) {
        capturedQueries.push({ sql, params });
        if (sql.includes('INSERT INTO subjects')) {
          return {
            rowCount: 1,
            rows: [
              {
                id: 99,
                code: params[0],
                name: params[1],
                department_id: params[2],
                program_id: params[3],
                semester: params[4],
                credits: params[5],
                is_elective: params[6],
                course_type: params[7],
                lecture_credits: params[8],
                practical_credits: params[9],
                lecture_hours: params[10],
                practical_hours: params[11],
                has_practical: params[12],
                ce_max: params[13],
                see_max: params[14],
                total_marks: params[15],
                admission_batch: params[16],
                source_document: params[17],
              },
            ],
          };
        }
        if (sql.includes('UPDATE subjects')) {
          return {
            rowCount: 1,
            rows: [
              {
                id: params[18],
                code: params[0],
                name: params[1],
                department_id: params[2],
                program_id: params[3],
                semester: params[4],
                credits: params[5],
                is_elective: params[6],
                course_type: params[7],
                lecture_credits: params[8],
                practical_credits: params[9],
                lecture_hours: params[10],
                practical_hours: params[11],
                has_practical: params[12],
                ce_max: params[13],
                see_max: params[14],
                total_marks: params[15],
                admission_batch: params[16],
                source_document: params[17],
              },
            ],
          };
        }
        return { rowCount: 1, rows: [] };
      },
    };
    return fn(client);
  };

  try {
    const created = await createSubject(
      {
        code: 'U32E6SEP',
        name: 'Startup and Entrepreneurship',
        departmentId: 1,
        programId: 1,
        semester: 2,
        courseType: 'VAC',
        examPattern: 'theory-50',
        admissionBatch: '2025-26',
        isElective: false,
      },
      actor
    );
    assert.equal(created.profile_code, 'theory-50');
    assert.equal(created.ce_max, 25);
    assert.equal(created.see_max, 25);
    assert.equal(created.total_marks, 50);
    assert.equal(created.course_type, 'VAC');
    assert.equal(created.admission_batch, '2025-26');

    const updated = await updateSubject(
      99,
      {
        code: 'U32A1LDP',
        name: 'Logic Development with Programming-II',
        departmentId: 1,
        programId: 1,
        semester: 2,
        courseType: 'MAJOR',
        examPattern: 'practical',
        admissionBatch: '2025-26',
        isElective: false,
      },
      actor
    );
    assert.equal(updated.profile_code, 'practical');
    assert.equal(updated.has_practical, true);
    assert.equal(updated.lecture_credits, 2);
    assert.equal(updated.practical_credits, 2);
    assert.equal(updated.practical_hours, 4);

    // Duplicate unique violation translates into 409 DUPLICATE_SUBJECT
    db.withTransaction = async (fn) =>
      fn({
        async query() {
          const err = new Error('duplicate key value violates unique constraint');
          err.code = '23505';
          throw err;
        },
      });
    await assert.rejects(
      () =>
        createSubject(
          {
            code: 'U32A1LDP',
            name: 'Duplicate',
            departmentId: 1,
            programId: 1,
            semester: 2,
            examPattern: 'practical',
            admissionBatch: '2025-26',
          },
          actor
        ),
      (err) => err.status === 409 && err.code === 'DUPLICATE_SUBJECT'
    );
  } finally {
    db.withTransaction = originalWithTx;
  }

  assert.equal(capturedQueries.some((q) => q.sql.includes('SUBJECT_CREATED') || q.params?.includes('SUBJECT_CREATED')), true);
});
