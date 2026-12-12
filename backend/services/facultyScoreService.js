const db = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { recordAudit } = require('../utils/audit');
const { notifyMarksForSheet } = require('./notificationService');

const ATTENDANCE_SLABS = [
  [90, 5],
  [80, 4],
  [75, 3],
  [65, 2],
  [50, 1],
  [0, 0],
];

const ENTRY_COLUMN_BY_KEY = {
  assignment: 'assignment_mark',
  viva: 'viva_mark',
  journal: 'journal_mark',
  practical: 'practical_mark',
  mcq: 'mcq_mark',
  int1: 'int1_mark',
  int2: 'int2_mark',
};

function attendanceMarksFromPct(pct) {
  const num = Number(pct || 0);
  const found = ATTENDANCE_SLABS.find(([min]) => num >= min);
  return found ? found[1] : 0;
}

function fieldsFor(subjectType = 'theory', subjectTotal = 100) {
  const fields = [
    { k: 'assignment', label: 'Assignment', max: 5 },
    { k: 'viva', label: 'Viva', max: 5 },
  ];
  if (subjectType === 'practical') {
    fields.push({ k: 'journal', label: 'Journal', max: 5 });
    fields.push({ k: 'practical', label: 'Practical', max: 10 });
  }
  if (subjectType === 'theory' && Number(subjectTotal) === 100) {
    fields.push({ k: 'mcq', label: 'MCQ', max: 10 });
  }
  fields.push({ k: 'int1', label: 'Internal 1', max: 20 });
  fields.push({ k: 'int2', label: 'Internal 2', max: 20 });
  return fields;
}

function parseMarkNum(v) {
  if (v === undefined || v === null || v === '' || v === 'AB') return 0;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

function isInvalidCell(v, max) {
  if (v === undefined || v === null || v === '' || v === 'AB') return false;
  const n = parseFloat(v);
  return !Number.isFinite(n) || n < 0 || n > max;
}

function goodMark(v, max) {
  return isInvalidCell(v, max) ? 0 : parseMarkNum(v);
}

function normalizeScoreValue(raw) {
  if (raw === undefined || raw === null) return '';
  let str = String(raw).trim().toUpperCase();
  if (str === 'A') str = 'AB';
  if (str === '' || str === 'AB') return str;
  if (!/^\d{1,2}(\.\d)?$/.test(str)) {
    throw new AppError(400, 'INVALID_SCORE_FORMAT', `Invalid mark value "${raw}". Use a number or AB.`);
  }
  return str;
}

function calcInternalScore(row, fields, attPct) {
  const plain = fields
    .filter((f) => !f.k.startsWith('int'))
    .reduce((sum, f) => sum + goodMark(row[f.k], f.max), 0);
  const best = Math.max(goodMark(row.int1, 20), goodMark(row.int2, 20));
  const am = attendanceMarksFromPct(attPct);
  const internalMax =
    fields.filter((f) => !f.k.startsWith('int')).reduce((sum, f) => sum + f.max, 0) + 20 + 5;
  return { best, am, total: Math.round((plain + best + am) * 10) / 10, internalMax };
}

function defaultSubjectType(row) {
  if (row.subject_type) return row.subject_type;
  if (row.teaching_group_type === 'LAB_BATCH') return 'practical';
  const name = String(row.subject_name || '').toLowerCase();
  if (name.includes('practical') || name.includes('lab')) return 'practical';
  return 'theory';
}

async function loadOwnedAllocation(client, facultyUserId, allocationId) {
  const res = await client.query(
    `SELECT ca.id AS allocation_id, ca.academic_year_id, ca.faculty_id, ca.subject_id,
            ca.division_id, ca.teaching_group_id,
            s.code AS subject_code, s.name AS subject_name, s.department_id, s.semester,
            p.code AS program_code, p.name AS program_name,
            d.name AS division_name,
            tg.code AS teaching_group_code, tg.group_type AS teaching_group_type,
            fss.id AS sheet_id, fss.subject_type, fss.subject_total, fss.status AS sheet_status,
            fss.edit_count, fss.submitted_at, fss.updated_at AS sheet_updated_at
     FROM class_allocations ca
     JOIN subjects s ON s.id = ca.subject_id
     JOIN divisions d ON d.id = ca.division_id
     JOIN programs p ON p.id = d.program_id
     LEFT JOIN teaching_groups tg ON tg.id = ca.teaching_group_id
     LEFT JOIN faculty_score_sheets fss ON fss.allocation_id = ca.id
     WHERE ca.id = $1 AND ca.faculty_id = $2`,
    [allocationId, facultyUserId]
  );
  if (res.rowCount === 0) {
    throw new AppError(404, 'ALLOCATION_NOT_FOUND', 'Subject allocation not found for your account.');
  }
  return res.rows[0];
}

async function listAssignedScoreSubjects(facultyUserId) {
  const res = await db.query(
    `SELECT ca.id AS allocation_id, ca.academic_year_id, ca.subject_id, ca.division_id,
            ca.teaching_group_id,
            s.code AS subject_code, s.name AS subject_name, s.semester,
            p.code AS program_code, p.name AS program_name,
            d.name AS division_name,
            tg.code AS teaching_group_code, tg.group_type AS teaching_group_type,
            fss.id AS sheet_id, fss.subject_type, fss.subject_total,
            COALESCE(fss.status, 'DRAFT') AS status,
            COALESCE(fss.edit_count, 0) AS edit_count,
            fss.submitted_at,
            (SELECT COUNT(*)::int
             FROM student_profiles sp
             JOIN users u ON u.id = sp.user_id
             WHERE sp.division_id = ca.division_id
               AND u.is_active = TRUE
               AND (ca.teaching_group_id IS NULL OR sp.teaching_group_id = ca.teaching_group_id)
            ) AS student_count
     FROM class_allocations ca
     JOIN subjects s ON s.id = ca.subject_id
     JOIN divisions d ON d.id = ca.division_id
     JOIN programs p ON p.id = d.program_id
     LEFT JOIN teaching_groups tg ON tg.id = ca.teaching_group_id
     LEFT JOIN faculty_score_sheets fss ON fss.allocation_id = ca.id
     WHERE ca.faculty_id = $1
     ORDER BY s.semester ASC, s.code ASC, d.name ASC`,
    [facultyUserId]
  );

  return {
    subjects: res.rows.map((r) => ({
      allocationId: r.allocation_id,
      subjectId: r.subject_id,
      code: r.subject_code,
      name: r.subject_name,
      semester: r.semester,
      programCode: r.program_code,
      divisionName: r.division_name,
      teachingGroupCode: r.teaching_group_code || null,
      type: defaultSubjectType(r),
      total: Number(r.subject_total || 100),
      status: r.status,
      locked: r.status === 'SUBMITTED',
      editCount: Number(r.edit_count || 0),
      submittedAt: r.submitted_at,
      studentCount: Number(r.student_count || 0),
    })),
  };
}

async function getScoreSheetDetail(facultyUserId, allocationId) {
  const alloc = await loadOwnedAllocation(db, facultyUserId, allocationId);
  const subjectType = defaultSubjectType(alloc);
  const subjectTotal = Number(alloc.subject_total || 100);
  const status = alloc.sheet_status || 'DRAFT';

  const studentsRes = await db.query(
    `SELECT sp.id AS student_profile_id, sp.roll_number, u.name AS student_name,
            fse.assignment_mark, fse.viva_mark, fse.journal_mark, fse.practical_mark,
            fse.mcq_mark, fse.int1_mark, fse.int2_mark,
            COUNT(ar.id) FILTER (WHERE ar.status = 'P')::int AS present_classes,
            COUNT(ar.id) FILTER (WHERE ar.status IN ('P', 'A'))::int AS total_classes
     FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     LEFT JOIN faculty_score_entries fse
       ON fse.sheet_id = $1 AND fse.student_profile_id = sp.id
     LEFT JOIN attendance_records ar
       ON ar.student_profile_id = sp.id AND ar.subject_id = $2
     WHERE sp.division_id = $3
       AND u.is_active = TRUE
       AND ($4::int IS NULL OR sp.teaching_group_id = $4)
     GROUP BY sp.id, sp.roll_number, u.name, fse.id
     ORDER BY sp.roll_number ASC`,
    [alloc.sheet_id || 0, alloc.subject_id, alloc.division_id, alloc.teaching_group_id]
  );

  const students = studentsRes.rows.map((r) => {
    const present = Number(r.present_classes || 0);
    const total = Number(r.total_classes || 0);
    const attPct = total > 0 ? Math.round((present * 100) / total) : 0;
    return {
      studentProfileId: r.student_profile_id,
      roll: r.roll_number,
      name: r.student_name,
      att: attPct,
      attClasses: { present, total },
      marks: {
        assignment: r.assignment_mark || '',
        viva: r.viva_mark || '',
        journal: r.journal_mark || '',
        practical: r.practical_mark || '',
        mcq: r.mcq_mark || '',
        int1: r.int1_mark || '',
        int2: r.int2_mark || '',
      },
    };
  });

  return {
    subject: {
      allocationId: alloc.allocation_id,
      subjectId: alloc.subject_id,
      code: alloc.subject_code,
      name: alloc.subject_name,
      semester: alloc.semester,
      programCode: alloc.program_code,
      divisionName: alloc.division_name,
      teachingGroupCode: alloc.teaching_group_code || null,
      type: subjectType,
      total: subjectTotal,
      status,
      locked: status === 'SUBMITTED',
      editCount: Number(alloc.edit_count || 0),
      submittedAt: alloc.submitted_at,
    },
    students,
  };
}

async function upsertScoreSheetAndEntries(client, facultyUserId, allocationId, body, nextStatus) {
  const alloc = await loadOwnedAllocation(client, facultyUserId, allocationId);

  if (alloc.sheet_status === 'SUBMITTED') {
    throw new AppError(409, 'SHEET_LOCKED', 'Submitted score sheet is locked. Click "Edit marks again" first.');
  }

  const subjectType = body.type === 'practical' ? 'practical' : body.type === 'theory' ? 'theory' : defaultSubjectType(alloc);
  const subjectTotal = subjectType === 'theory' && Number(body.total) === 50 ? 50 : 100;
  const fields = fieldsFor(subjectType, subjectTotal);

  const rawEntries = Array.isArray(body.entries) ? body.entries : [];

  const eligibleRes = await client.query(
    `SELECT sp.id
     FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     WHERE sp.division_id = $1
       AND u.is_active = TRUE
       AND ($2::int IS NULL OR sp.teaching_group_id = $2)`,
    [alloc.division_id, alloc.teaching_group_id]
  );
  const eligibleIds = new Set(eligibleRes.rows.map((r) => r.id));

  const normalizedEntries = rawEntries.map((item) => {
    const studentProfileId = Number(item?.studentProfileId);
    if (!eligibleIds.has(studentProfileId)) {
      throw new AppError(400, 'STUDENT_NOT_IN_CLASS', `Student ${studentProfileId} is not enrolled in this subject.`);
    }
    const cleanMarks = {};
    for (const key of Object.keys(ENTRY_COLUMN_BY_KEY)) {
      cleanMarks[key] = normalizeScoreValue(item?.marks?.[key]);
    }
    if (nextStatus === 'SUBMITTED') {
      for (const f of fields) {
        if (isInvalidCell(cleanMarks[f.k], f.max)) {
          throw new AppError(400, 'INVALID_MARKS', `${f.label} mark exceeds maximum (${f.max}). Fix red cells first.`);
        }
      }
    }
    return { studentProfileId, cleanMarks };
  });

  const submittedAt = nextStatus === 'SUBMITTED' ? new Date().toISOString() : null;
  const submittedBy = nextStatus === 'SUBMITTED' ? facultyUserId : null;

  // Capture existing marks before overwriting so we only notify on newly added or changed components.
  const previousMarksMap = new Map();
  if (alloc.sheet_id) {
    const prevRes = await client.query(
      `SELECT student_profile_id, assignment_mark, viva_mark, journal_mark,
              practical_mark, mcq_mark, int1_mark, int2_mark
       FROM faculty_score_entries WHERE sheet_id = $1`,
      [alloc.sheet_id]
    );
    for (const row of prevRes.rows) {
      previousMarksMap.set(row.student_profile_id, {
        assignment: row.assignment_mark || '',
        viva: row.viva_mark || '',
        journal: row.journal_mark || '',
        practical: row.practical_mark || '',
        mcq: row.mcq_mark || '',
        int1: row.int1_mark || '',
        int2: row.int2_mark || '',
      });
    }
  }

  const sheetRes = await client.query(
    `INSERT INTO faculty_score_sheets
       (department_id, allocation_id, academic_year_id, subject_id, division_id, teaching_group_id,
        faculty_id, subject_type, subject_total, status, submitted_at, submitted_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12::int, NOW())
     ON CONFLICT (allocation_id) DO UPDATE
       SET subject_type = EXCLUDED.subject_type,
           subject_total = EXCLUDED.subject_total,
           status = EXCLUDED.status,
           submitted_at = COALESCE(EXCLUDED.submitted_at, faculty_score_sheets.submitted_at),
           submitted_by = COALESCE(EXCLUDED.submitted_by, faculty_score_sheets.submitted_by),
           updated_at = NOW()
     RETURNING id`,
    [
      alloc.department_id,
      alloc.allocation_id,
      alloc.academic_year_id,
      alloc.subject_id,
      alloc.division_id,
      alloc.teaching_group_id,
      facultyUserId,
      subjectType,
      subjectTotal,
      nextStatus,
      submittedAt,
      submittedBy,
    ]
  );

  const sheetId = sheetRes.rows[0].id;

  for (const entry of normalizedEntries) {
    const m = entry.cleanMarks;
    await client.query(
      `INSERT INTO faculty_score_entries
         (sheet_id, student_profile_id, assignment_mark, viva_mark, journal_mark,
          practical_mark, mcq_mark, int1_mark, int2_mark, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
       ON CONFLICT (sheet_id, student_profile_id) DO UPDATE
         SET assignment_mark = EXCLUDED.assignment_mark,
             viva_mark = EXCLUDED.viva_mark,
             journal_mark = EXCLUDED.journal_mark,
             practical_mark = EXCLUDED.practical_mark,
             mcq_mark = EXCLUDED.mcq_mark,
             int1_mark = EXCLUDED.int1_mark,
             int2_mark = EXCLUDED.int2_mark,
             updated_at = NOW()`,
      [
        sheetId,
        entry.studentProfileId,
        m.assignment,
        m.viva,
        m.journal,
        m.practical,
        m.mcq,
        m.int1,
        m.int2,
      ]
    );
  }

  return {
    alloc,
    sheetId,
    subjectType,
    subjectTotal,
    entryCount: normalizedEntries.length,
    normalizedEntries,
    previousMarksMap,
  };
}

async function saveScoreDraft(facultyUserId, allocationId, body, ipAddress = null) {
  await db.withTransaction(async (client) => {
    const res = await upsertScoreSheetAndEntries(client, facultyUserId, allocationId, body, 'DRAFT');
    await recordAudit(client, {
      actorUserId: facultyUserId,
      actorRole: 'FACULTY',
      action: 'SCORES_DRAFT_SAVED',
      entityType: 'faculty_score_sheet',
      entityId: res.sheetId,
      details: {
        departmentId: res.alloc.department_id,
        allocationId,
        subjectType: res.subjectType,
        subjectTotal: res.subjectTotal,
        entryCount: res.entryCount,
      },
      ipAddress,
    });
  });
  return getScoreSheetDetail(facultyUserId, allocationId);
}

async function saveAndNotifyScoreDraft(facultyUserId, allocationId, body, ipAddress = null) {
  let notifiedCount = 0;
  await db.withTransaction(async (client) => {
    const res = await upsertScoreSheetAndEntries(client, facultyUserId, allocationId, body, 'DRAFT');
    notifiedCount = await notifyMarksForSheet(client, {
      actorUserId: facultyUserId,
      alloc: res.alloc,
      sheetId: res.sheetId,
      subjectType: res.subjectType,
      subjectTotal: res.subjectTotal,
      nextStatus: 'DRAFT',
      previousMarksMap: res.previousMarksMap,
      entries: res.normalizedEntries,
      notifyMode: 'SAVE_NOTIFY',
    });
    await recordAudit(client, {
      actorUserId: facultyUserId,
      actorRole: 'FACULTY',
      action: 'SCORES_DRAFT_NOTIFIED',
      entityType: 'faculty_score_sheet',
      entityId: res.sheetId,
      details: {
        departmentId: res.alloc.department_id,
        allocationId,
        subjectType: res.subjectType,
        subjectTotal: res.subjectTotal,
        entryCount: res.entryCount,
        notifiedCount,
      },
      ipAddress,
    });
  });
  const detail = await getScoreSheetDetail(facultyUserId, allocationId);
  return { ...detail, notifiedCount };
}

async function submitScoreSheet(facultyUserId, allocationId, body, ipAddress = null) {
  let notifiedCount = 0;
  await db.withTransaction(async (client) => {
    const res = await upsertScoreSheetAndEntries(client, facultyUserId, allocationId, body, 'SUBMITTED');
    notifiedCount = await notifyMarksForSheet(client, {
      actorUserId: facultyUserId,
      alloc: res.alloc,
      sheetId: res.sheetId,
      subjectType: res.subjectType,
      subjectTotal: res.subjectTotal,
      nextStatus: 'SUBMITTED',
      previousMarksMap: res.previousMarksMap,
      entries: res.normalizedEntries,
      notifyMode: 'SUBMIT',
    });
    await recordAudit(client, {
      actorUserId: facultyUserId,
      actorRole: 'FACULTY',
      action: 'SCORES_SUBMITTED',
      entityType: 'faculty_score_sheet',
      entityId: res.sheetId,
      details: {
        departmentId: res.alloc.department_id,
        allocationId,
        subjectType: res.subjectType,
        subjectTotal: res.subjectTotal,
        entryCount: res.entryCount,
        notifiedCount,
      },
      ipAddress,
    });
  });
  const detail = await getScoreSheetDetail(facultyUserId, allocationId);
  return { ...detail, notifiedCount };
}

async function reopenScoreSheet(facultyUserId, allocationId, ipAddress = null) {
  await db.withTransaction(async (client) => {
    const alloc = await loadOwnedAllocation(client, facultyUserId, allocationId);
    if (!alloc.sheet_id || alloc.sheet_status !== 'SUBMITTED') {
      throw new AppError(400, 'NOT_SUBMITTED', 'Only a submitted score sheet can be reopened for editing.');
    }

    await client.query(
      `UPDATE faculty_score_sheets
       SET status = 'DRAFT', edit_count = edit_count + 1, updated_at = NOW()
       WHERE id = $1`,
      [alloc.sheet_id]
    );

    await recordAudit(client, {
      actorUserId: facultyUserId,
      actorRole: 'FACULTY',
      action: 'SCORES_REOPENED',
      entityType: 'faculty_score_sheet',
      entityId: alloc.sheet_id,
      details: { departmentId: alloc.department_id, allocationId, newEditCount: Number(alloc.edit_count || 0) + 1 },
      ipAddress,
    });
  });

  return getScoreSheetDetail(facultyUserId, allocationId);
}

module.exports = {
  ATTENDANCE_SLABS,
  attendanceMarksFromPct,
  fieldsFor,
  isInvalidCell,
  normalizeScoreValue,
  calcInternalScore,
  listAssignedScoreSubjects,
  getScoreSheetDetail,
  saveScoreDraft,
  saveAndNotifyScoreDraft,
  submitScoreSheet,
  reopenScoreSheet,
};
