const db = require('../config/db');
const { AppError } = require('../middleware/errorHandler');

const ATTENDANCE_SLABS = [
  [90, 5],
  [80, 4],
  [75, 3],
  [65, 2],
  [50, 1],
  [0, 0],
];

const COMPONENT_LABELS = {
  assignment: 'Assignment',
  viva: 'Viva',
  journal: 'Journal',
  practical: 'Practical',
  mcq: 'MCQ',
  int1: 'Internal 1',
  int2: 'Internal 2',
};

function attMarksFromPct(pct) {
  const num = Number(pct || 0);
  const found = ATTENDANCE_SLABS.find(([min]) => num >= min);
  return found ? found[1] : 0;
}

function activeFieldsFor(subjectType = 'theory', subjectTotal = 100) {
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

function calcSubjectBreakdown(marksRow, fields, attPct) {
  const plain = fields
    .filter((f) => !f.k.startsWith('int'))
    .reduce((sum, f) => sum + (isInvalidCell(marksRow[f.k], f.max) ? 0 : parseMarkNum(marksRow[f.k])), 0);
  const i1 = isInvalidCell(marksRow.int1, 20) ? 0 : parseMarkNum(marksRow.int1);
  const i2 = isInvalidCell(marksRow.int2, 20) ? 0 : parseMarkNum(marksRow.int2);
  const best = Math.max(i1, i2);
  const am = attMarksFromPct(attPct);
  const internalMax =
    fields.filter((f) => !f.k.startsWith('int')).reduce((sum, f) => sum + f.max, 0) + 20 + 5;
  return { best, am, total: Math.round((plain + best + am) * 10) / 10, internalMax };
}

/** Formats concise per-subject marks notification title from changed component keys. */
function formatMarksNotificationTitle(changedKeys, isFinalSubmit = false) {
  const labels = changedKeys.map((k) => COMPONENT_LABELS[k] || k);
  const verb = isFinalSubmit ? 'submitted' : 'updated';
  if (labels.length === 0) return isFinalSubmit ? 'Internal marks finalized' : 'Internal marks updated';
  if (labels.length === 1) return `${labels[0]} marks ${verb}`;
  if (labels.length === 2) return `${labels[0]} & ${labels[1]} marks ${verb}`;
  return `${labels[0]}, ${labels[1]} & ${labels.length - 2} more ${verb}`;
}

/** Builds deterministic signature of filled component marks for a sheet. */
function buildMarksSignature(marks = {}, fieldKeys = []) {
  return JSON.stringify(fieldKeys.map((k) => [k, String(marks[k] ?? '').trim()]));
}

/** Detects which component marks were newly entered or modified for one student. */
function detectChangedComponentsForStudent(prevMarks = {}, nextMarks = {}, fieldKeys = []) {
  const changed = [];
  for (const key of fieldKeys) {
    const prevVal = String(prevMarks[key] ?? '').trim();
    const nextVal = String(nextMarks[key] ?? '').trim();
    if (nextVal !== '' && nextVal !== prevVal) {
      changed.push(key);
    }
  }
  return changed;
}

async function notifyMarksForSheet(
  client,
  { actorUserId, alloc, sheetId, subjectType, subjectTotal, nextStatus, previousMarksMap, entries, notifyMode }
) {
  if (notifyMode !== 'SAVE_NOTIFY' && notifyMode !== 'SUBMIT') return 0;

  const fields = activeFieldsFor(subjectType, subjectTotal);
  const fieldKeys = fields.map((f) => f.k);
  const isFinal = notifyMode === 'SUBMIT';
  let created = 0;

  // Compare against the last sent MARKS notification too so Save Draft -> Save & Notify
  // always delivers unnotified draft marks to students.
  const latestNotifRes = await client.query(
    `SELECT DISTINCT ON (student_profile_id)
            student_profile_id,
            payload->>'marksSignature' AS marks_signature
     FROM student_notifications
     WHERE allocation_id = $1 AND category = 'MARKS'
     ORDER BY student_profile_id, created_at DESC, id DESC`,
    [alloc.allocation_id]
  );
  const lastSigMap = new Map(latestNotifRes.rows.map((r) => [r.student_profile_id, r.marks_signature || null]));

  for (const entry of entries) {
    const filledKeys = fieldKeys.filter((k) => String(entry.cleanMarks[k] ?? '').trim() !== '');
    if (filledKeys.length === 0) continue;

    const currentSig = buildMarksSignature(entry.cleanMarks, fieldKeys);
    const prevMarks = previousMarksMap.get(entry.studentProfileId) || {};
    let changedKeys = detectChangedComponentsForStudent(prevMarks, entry.cleanMarks, fieldKeys);

    if (changedKeys.length === 0) {
      const alreadyNotifiedSameMarks = !isFinal && lastSigMap.get(entry.studentProfileId) === currentSig;
      if (alreadyNotifiedSameMarks) continue;
      changedKeys = filledKeys;
    }

    const title = formatMarksNotificationTitle(changedKeys, isFinal);
    const highlightedKey = changedKeys[0];
    const highlightedLabel = COMPONENT_LABELS[highlightedKey] || highlightedKey;
    const highlightedVal = entry.cleanMarks[highlightedKey];
    const message = `${alloc.subject_code} · ${alloc.subject_name} (${highlightedLabel}: ${highlightedVal})`;

    await client.query(
      `INSERT INTO student_notifications
         (student_profile_id, department_id, subject_id, allocation_id, category, title, message, payload, actor_user_id)
       VALUES ($1, $2, $3, $4, 'MARKS', $5, $6, $7::jsonb, $8)`,
      [
        entry.studentProfileId,
        alloc.department_id,
        alloc.subject_id,
        alloc.allocation_id,
        title,
        message,
        JSON.stringify({
          allocationId: alloc.allocation_id,
          sheetId,
          subjectType,
          subjectTotal,
          sheetStatus: nextStatus,
          changedComponents: changedKeys,
          highlightedComponent: highlightedKey,
          marksSignature: currentSig,
        }),
        actorUserId,
      ]
    );
    created += 1;
  }

  return created;
}

async function notifyAttendanceAlertIfNeeded(
  client,
  { actorUserId, departmentId, sessionId, subjectId, studentProfileId, status, sessionDate }
) {
  // Only alert on Absent ('A') — never spam on Present ('P') or NA
  if (status !== 'A') return false;

  const [subjRes, statsRes] = await Promise.all([
    client.query(`SELECT code, name FROM subjects WHERE id = $1`, [subjectId]),
    client.query(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'P')::int AS present_classes,
         COUNT(*) FILTER (WHERE status IN ('P', 'A'))::int AS total_classes
       FROM attendance_records
       WHERE student_profile_id = $1 AND subject_id = $2`,
      [studentProfileId, subjectId]
    ),
  ]);

  if (subjRes.rowCount === 0) return false;
  const subj = subjRes.rows[0];
  const present = Number(statsRes.rows[0]?.present_classes || 0);
  const total = Number(statsRes.rows[0]?.total_classes || 0);
  const pct = total > 0 ? Math.round((present * 1000) / total) / 10 : 0;
  const belowThreshold = total > 0 && pct < 75;

  const title = belowThreshold
    ? `Marked Absent · Course below 75% (${pct}%)`
    : `Marked Absent (${sessionDate})`;
  const message = `${subj.code} · ${subj.name} — ${present}/${total} classes attended (${pct}%)`;
  const payload = JSON.stringify({
    sessionDate,
    status: 'A',
    coursePercent: pct,
    present,
    total,
    belowThreshold,
  });

  const existingRes = await client.query(
    `SELECT id FROM student_notifications
     WHERE student_profile_id = $1 AND attendance_session_id = $2 AND category = 'ATTENDANCE'
     LIMIT 1`,
    [studentProfileId, sessionId]
  );

  if (existingRes.rowCount > 0) {
    await client.query(
      `UPDATE student_notifications
       SET title = $2, message = $3, payload = $4::jsonb, actor_user_id = $5, is_read = FALSE, read_at = NULL, created_at = NOW()
       WHERE id = $1`,
      [existingRes.rows[0].id, title, message, payload, actorUserId]
    );
  } else {
    await client.query(
      `INSERT INTO student_notifications
         (student_profile_id, department_id, subject_id, attendance_session_id, category, title, message, payload, actor_user_id)
       VALUES ($1, $2, $3, $4, 'ATTENDANCE', $5, $6, $7::jsonb, $8)`,
      [studentProfileId, departmentId, subjectId, sessionId, title, message, payload, actorUserId]
    );
  }
  return true;
}

async function notifyMaterialUploaded(
  client,
  { actorUserId, departmentId, programId, semester, subjectId, materialId, title, unitFolder, materialType, fileName }
) {
  const [subjRes, studentsRes] = await Promise.all([
    client.query(`SELECT code, name FROM subjects WHERE id = $1`, [subjectId]),
    client.query(
      `SELECT sp.id
       FROM student_profiles sp
       JOIN users u ON u.id = sp.user_id
       WHERE sp.program_id = $1 AND sp.semester >= $2 AND u.is_active = TRUE`,
      [programId, semester]
    ),
  ]);

  if (subjRes.rowCount === 0 || studentsRes.rowCount === 0) return 0;
  const subj = subjRes.rows[0];
  const notifTitle = `New material: ${title}`;
  const notifMessage = `${subj.code} · Sem ${semester} · ${unitFolder} (${fileName})`;
  const payload = JSON.stringify({
    materialId,
    subjectId,
    semester: Number(semester),
    unitFolder,
    materialType,
    fileName,
  });

  for (const st of studentsRes.rows) {
    await client.query(
      `INSERT INTO student_notifications
         (student_profile_id, department_id, subject_id, material_id, category, title, message, payload, actor_user_id)
       VALUES ($1, $2, $3, $4, 'MATERIAL', $5, $6, $7::jsonb, $8)`,
      [st.id, departmentId, subjectId, materialId, notifTitle, notifMessage, payload, actorUserId]
    );
  }
  return studentsRes.rowCount;
}

async function resolveStudentProfileId(userId) {
  const res = await db.query(`SELECT id FROM student_profiles WHERE user_id = $1`, [userId]);
  if (res.rowCount === 0) {
    throw new AppError(404, 'STUDENT_PROFILE_NOT_FOUND', 'Student profile not found.');
  }
  return res.rows[0].id;
}

function formatNotificationItem(row) {
  return {
    id: row.id,
    category: row.category,
    subjectId: row.subject_id,
    subjectCode: row.subject_code || null,
    subjectName: row.subject_name || null,
    allocationId: row.allocation_id,
    materialId: row.material_id,
    attendanceSessionId: row.attendance_session_id,
    title: row.title,
    message: row.message,
    payload: row.payload || {},
    actorName: row.actor_name || null,
    isRead: Boolean(row.is_read),
    readAt: row.read_at,
    createdAt: row.created_at,
  };
}

async function listStudentNotifications(userId, { category = 'all' } = {}) {
  const studentProfileId = await resolveStudentProfileId(userId);
  const params = [studentProfileId];
  const where = ['sn.student_profile_id = $1'];

  const catUpper = String(category || 'all').toUpperCase();
  if (catUpper === 'MARKS' || catUpper === 'ATTENDANCE' || catUpper === 'MATERIAL') {
    params.push(catUpper);
    where.push(`sn.category = $${params.length}`);
  }

  const [rowsRes, unreadRes] = await Promise.all([
    db.query(
      `SELECT sn.*,
              s.code AS subject_code, s.name AS subject_name,
              u.name AS actor_name
       FROM student_notifications sn
       LEFT JOIN subjects s ON s.id = sn.subject_id
       LEFT JOIN users u ON u.id = sn.actor_user_id
       WHERE ${where.join(' AND ')}
       ORDER BY sn.created_at DESC
       LIMIT 50`,
      params
    ),
    db.query(
      `SELECT COUNT(*)::int AS unread
       FROM student_notifications
       WHERE student_profile_id = $1 AND is_read = FALSE`,
      [studentProfileId]
    ),
  ]);

  return {
    unreadCount: Number(unreadRes.rows[0]?.unread || 0),
    notifications: rowsRes.rows.map(formatNotificationItem),
  };
}

async function markNotificationRead(userId, notificationId) {
  const studentProfileId = await resolveStudentProfileId(userId);
  const res = await db.query(
    `UPDATE student_notifications
     SET is_read = TRUE, read_at = COALESCE(read_at, NOW())
     WHERE id = $1 AND student_profile_id = $2
     RETURNING id`,
    [notificationId, studentProfileId]
  );
  if (res.rowCount === 0) {
    throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
  }
  return { id: notificationId, isRead: true };
}

async function markAllNotificationsRead(userId) {
  const studentProfileId = await resolveStudentProfileId(userId);
  const res = await db.query(
    `UPDATE student_notifications
     SET is_read = TRUE, read_at = COALESCE(read_at, NOW())
     WHERE student_profile_id = $1 AND is_read = FALSE`,
    [studentProfileId]
  );
  return { updatedCount: res.rowCount };
}

async function getStudentNotificationDetail(userId, notificationId) {
  const studentProfileId = await resolveStudentProfileId(userId);

  const notifRes = await db.query(
    `SELECT sn.*, s.code AS subject_code, s.name AS subject_name, s.semester AS subject_semester,
            u.name AS actor_name
     FROM student_notifications sn
     LEFT JOIN subjects s ON s.id = sn.subject_id
     LEFT JOIN users u ON u.id = sn.actor_user_id
     WHERE sn.id = $1 AND sn.student_profile_id = $2`,
    [notificationId, studentProfileId]
  );

  if (notifRes.rowCount === 0) {
    throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
  }
  const notif = notifRes.rows[0];

  if (!notif.is_read) {
    await db.query(
      `UPDATE student_notifications SET is_read = TRUE, read_at = NOW() WHERE id = $1`,
      [notif.id]
    );
  }

  const base = formatNotificationItem({ ...notif, is_read: true });

  if (notif.category === 'MATERIAL') {
    return {
      notification: base,
      redirectModel: 'materials',
      detail: {
        materialId: notif.material_id,
        subjectId: notif.subject_id,
        subjectCode: notif.subject_code,
        subjectName: notif.subject_name,
        ...(notif.payload || {}),
      },
    };
  }

  if (notif.category === 'ATTENDANCE') {
    const attStatsRes = await db.query(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'P')::int AS present_classes,
         COUNT(*) FILTER (WHERE status IN ('P', 'A'))::int AS total_classes
       FROM attendance_records
       WHERE student_profile_id = $1 AND subject_id = $2`,
      [studentProfileId, notif.subject_id]
    );
    const present = Number(attStatsRes.rows[0]?.present_classes || 0);
    const total = Number(attStatsRes.rows[0]?.total_classes || 0);
    const pct = total > 0 ? Math.round((present * 1000) / total) / 10 : 0;

    return {
      notification: base,
      redirectModel: null,
      detail: {
        subjectCode: notif.subject_code,
        subjectName: notif.subject_name,
        facultyName: notif.actor_name,
        sessionDate: notif.payload?.sessionDate || null,
        status: notif.payload?.status || 'A',
        present,
        total,
        coursePercent: pct,
        belowThreshold: total > 0 && pct < 75,
      },
    };
  }

  // MARKS: Return ONLY this single subject's component marks for the logged-in student
  const allocationId = notif.allocation_id || notif.payload?.allocationId;
  const sheetRes = await db.query(
    `SELECT fss.*, u.name AS faculty_name,
            fse.assignment_mark, fse.viva_mark, fse.journal_mark, fse.practical_mark,
            fse.mcq_mark, fse.int1_mark, fse.int2_mark
     FROM faculty_score_sheets fss
     JOIN users u ON u.id = fss.faculty_id
     LEFT JOIN faculty_score_entries fse
       ON fse.sheet_id = fss.id AND fse.student_profile_id = $1
     WHERE ($2::int IS NOT NULL AND fss.allocation_id = $2)
        OR ($2::int IS NULL AND fss.subject_id = $3)
     ORDER BY fss.updated_at DESC
     LIMIT 1`,
    [studentProfileId, allocationId || null, notif.subject_id]
  );

  const sheet = sheetRes.rows[0];
  const subjectType = sheet?.subject_type || notif.payload?.subjectType || 'theory';
  const subjectTotal = Number(sheet?.subject_total || notif.payload?.subjectTotal || 100);
  const fields = activeFieldsFor(subjectType, subjectTotal);

  const marks = {
    assignment: sheet?.assignment_mark || '',
    viva: sheet?.viva_mark || '',
    journal: sheet?.journal_mark || '',
    practical: sheet?.practical_mark || '',
    mcq: sheet?.mcq_mark || '',
    int1: sheet?.int1_mark || '',
    int2: sheet?.int2_mark || '',
  };

  const attRes = await db.query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'P')::int AS present_classes,
       COUNT(*) FILTER (WHERE status IN ('P', 'A'))::int AS total_classes
     FROM attendance_records
     WHERE student_profile_id = $1 AND subject_id = $2`,
    [studentProfileId, notif.subject_id]
  );
  const present = Number(attRes.rows[0]?.present_classes || 0);
  const total = Number(attRes.rows[0]?.total_classes || 0);
  const attPct = total > 0 ? Math.round((present * 100) / total) : 0;

  const calc = calcSubjectBreakdown(marks, fields, attPct);

  return {
    notification: base,
    redirectModel: null,
    detail: {
      subjectId: notif.subject_id,
      subjectCode: notif.subject_code,
      subjectName: notif.subject_name,
      semester: notif.subject_semester,
      facultyName: sheet?.faculty_name || notif.actor_name,
      subjectType,
      subjectTotal,
      sheetStatus: sheet?.status || notif.payload?.sheetStatus || 'DRAFT',
      updatedAt: sheet?.updated_at || notif.created_at,
      changedComponents: notif.payload?.changedComponents || [],
      highlightedComponent: notif.payload?.highlightedComponent || null,
      fields,
      marks,
      attPct,
      calc,
    },
  };
}

module.exports = {
  COMPONENT_LABELS,
  activeFieldsFor,
  buildMarksSignature,
  calcSubjectBreakdown,
  formatMarksNotificationTitle,
  detectChangedComponentsForStudent,
  notifyMarksForSheet,
  notifyAttendanceAlertIfNeeded,
  notifyMaterialUploaded,
  listStudentNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  getStudentNotificationDetail,
};
