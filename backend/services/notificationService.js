const db = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { normalizeBatch, sqlBatchMatches, sqlParamBatchMatches } = require('../utils/batchScope');
const {
  resolveProfileCode,
  extractInputFields,
  evaluateProfileScore,
  loadAssessmentProfile,
} = require('./assessmentProfileService');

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
  {
    actorUserId,
    alloc,
    sheetId,
    subjectType,
    subjectTotal,
    profileCode,
    ceMax,
    fields: providedFields,
    nextStatus,
    previousMarksMap,
    entries,
    notifyMode,
  }
) {
  if (notifyMode !== 'SAVE_NOTIFY' && notifyMode !== 'SUBMIT') return 0;

  const fields = Array.isArray(providedFields) && providedFields.length
    ? providedFields
    : activeFieldsFor(subjectType, subjectTotal);
  const labelMap = Object.fromEntries(fields.map((f) => [f.k, f.label]));
  const fieldKeys = fields.map((f) => f.k);
  const isFinal = notifyMode === 'SUBMIT';
  let created = 0;

  // Deduplicate across co-teachers for the same (student, subject) so CO_TEACHER
  // and PRIMARY saves/submissions never emit duplicate MARKS alerts.
  const latestNotifRes = await client.query(
    `SELECT DISTINCT ON (student_profile_id)
            student_profile_id,
            payload->>'marksSignature' AS marks_signature,
            payload->>'sheetStatus' AS sheet_status
     FROM student_notifications
     WHERE subject_id = $1 AND category = 'MARKS'
     ORDER BY student_profile_id, created_at DESC, id DESC`,
    [alloc.subject_id]
  );
  const lastSigMap = new Map(
    latestNotifRes.rows.map((r) => [
      r.student_profile_id,
      { marksSignature: r.marks_signature || null, sheetStatus: r.sheet_status || null },
    ])
  );

  for (const entry of entries) {
    const filledKeys = fieldKeys.filter((k) => String(entry.cleanMarks[k] ?? '').trim() !== '');
    if (filledKeys.length === 0) continue;

    const currentSig = buildMarksSignature(entry.cleanMarks, fieldKeys);
    const prevMarks = previousMarksMap.get(entry.studentProfileId) || {};
    let changedKeys = detectChangedComponentsForStudent(prevMarks, entry.cleanMarks, fieldKeys);

    const lastNotif = lastSigMap.get(entry.studentProfileId);
    if (changedKeys.length === 0) {
      const sameSignature = lastNotif?.marksSignature === currentSig;
      const alreadyNotifiedSameMarks =
        sameSignature && (!isFinal || lastNotif?.sheetStatus === 'SUBMITTED');
      if (alreadyNotifiedSameMarks) continue;
      changedKeys = filledKeys;
    }

    const labels = changedKeys.map((k) => labelMap[k] || COMPONENT_LABELS[k] || k);
    const verb = isFinal ? 'submitted' : 'updated';
    const title =
      labels.length === 0
        ? isFinal
          ? 'Internal marks finalized'
          : 'Internal marks updated'
        : labels.length === 1
          ? `${labels[0]} marks ${verb}`
          : labels.length === 2
            ? `${labels[0]} & ${labels[1]} marks ${verb}`
            : `${labels[0]}, ${labels[1]} & ${labels.length - 2} more ${verb}`;

    const highlightedKey = changedKeys[0];
    const highlightedLabel = labelMap[highlightedKey] || COMPONENT_LABELS[highlightedKey] || highlightedKey;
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
          profileCode: profileCode || null,
          ceMax: ceMax || null,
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
  const subjRes = await client.query(`SELECT code, name, admission_batch FROM subjects WHERE id = $1`, [subjectId]);
  if (subjRes.rowCount === 0) return 0;
  const subj = subjRes.rows[0];

  const studentsRes = await client.query(
    `SELECT sp.id
     FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     WHERE sp.program_id = $1
       AND sp.semester >= $2
       AND u.is_active = TRUE
       AND ${sqlBatchMatches('sp.admission_batch', '$3::text')}`,
    [programId, semester, subj.admission_batch || null]
  );

  if (studentsRes.rowCount === 0) return 0;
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

async function notifyMarksApproved(
  client,
  { actorUserId, approval, students = [], profileCode, ceMax, fields = [] }
) {
  if (!students.length) return 0;

  const fieldKeys = fields.map((f) => f.k);
  const latestApprovedRes = await client.query(
    `SELECT DISTINCT ON (student_profile_id)
            student_profile_id,
            payload->>'marksSignature' AS marks_signature,
            payload->>'sheetStatus' AS sheet_status
     FROM student_notifications
     WHERE subject_id = $1 AND category = 'MARKS'
     ORDER BY student_profile_id, created_at DESC, id DESC`,
    [approval.subject_id]
  );
  const lastByStudent = new Map(
    latestApprovedRes.rows.map((r) => [
      r.student_profile_id,
      { marksSignature: r.marks_signature || null, sheetStatus: r.sheet_status || null },
    ])
  );

  let created = 0;
  for (const st of students) {
    const cleanMarks = {};
    for (const k of fieldKeys) {
      cleanMarks[k] = st.marks?.[k] ?? '';
    }
    const filledKeys = fieldKeys.filter((k) => String(cleanMarks[k] ?? '').trim() !== '');
    if (filledKeys.length === 0) continue;

    const currentSig = buildMarksSignature(cleanMarks, fieldKeys);
    const prev = lastByStudent.get(st.studentProfileId);
    if (prev?.sheetStatus === 'APPROVED' && prev?.marksSignature === currentSig) {
      continue;
    }

    const total = st.calc?.total ?? 0;
    const title = 'Internal marks approved';
    const message = `${approval.subject_code} · ${approval.subject_name} CE approved (${total}/${ceMax})`;

    await client.query(
      `INSERT INTO student_notifications
         (student_profile_id, department_id, subject_id, category, title, message, payload, actor_user_id)
       VALUES ($1, $2, $3, 'MARKS', $4, $5, $6::jsonb, $7)`,
      [
        st.studentProfileId,
        approval.department_id,
        approval.subject_id,
        title,
        message,
        JSON.stringify({
          approvalId: approval.id,
          termId: approval.term_id,
          profileCode: profileCode || null,
          ceMax,
          sheetStatus: 'APPROVED',
          marksSignature: currentSig,
        }),
        actorUserId,
      ]
    );
    created += 1;
  }

  return created;
}

async function resolveStudentScope(userId) {
  const res = await db.query(
    `SELECT id, division_id, admission_batch FROM student_profiles WHERE user_id = $1`,
    [userId]
  );
  if (res.rowCount === 0) {
    throw new AppError(404, 'STUDENT_PROFILE_NOT_FOUND', 'Student profile not found.');
  }
    return {
      studentProfileId: res.rows[0].id,
      divisionId: res.rows[0].division_id,
      admissionBatch: normalizeBatch(res.rows[0].admission_batch),
    };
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
  const { studentProfileId, divisionId, admissionBatch } = await resolveStudentScope(userId);
  const approvalGateSql = `(sn.category <> 'MARKS' OR EXISTS (
    SELECT 1
    FROM subject_ce_approvals sca
    WHERE sca.subject_id = sn.subject_id
      AND sca.division_id = $3
      AND sca.status = 'APPROVED'
  ))`;
  const params = [studentProfileId, admissionBatch, divisionId || null];
  const where = [
    'sn.student_profile_id = $1',
    `(sn.subject_id IS NULL OR ${sqlParamBatchMatches(2, 's.admission_batch')})`,
    approvalGateSql,
  ];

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
       FROM student_notifications sn
       LEFT JOIN subjects s ON s.id = sn.subject_id
       WHERE sn.student_profile_id = $1
         AND sn.is_read = FALSE
         AND (sn.subject_id IS NULL OR ${sqlParamBatchMatches(2, 's.admission_batch')})
         AND ${approvalGateSql}`,
      [studentProfileId, admissionBatch, divisionId || null]
    ),
  ]);

  return {
    unreadCount: Number(unreadRes.rows[0]?.unread || 0),
    notifications: rowsRes.rows.map(formatNotificationItem),
  };
}

async function markNotificationRead(userId, notificationId) {
  const { studentProfileId } = await resolveStudentScope(userId);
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
  const { studentProfileId, admissionBatch } = await resolveStudentScope(userId);
  const res = await db.query(
    `UPDATE student_notifications sn
     SET is_read = TRUE, read_at = COALESCE(read_at, NOW())
     FROM (
       SELECT sn2.id
       FROM student_notifications sn2
       LEFT JOIN subjects s ON s.id = sn2.subject_id
       WHERE sn2.student_profile_id = $1
         AND sn2.is_read = FALSE
         AND (sn2.subject_id IS NULL OR ${sqlParamBatchMatches(2, 's.admission_batch')})
     ) scoped
     WHERE sn.id = scoped.id`,
    [studentProfileId, admissionBatch]
  );
  return { updatedCount: res.rowCount };
}

async function getStudentNotificationDetail(userId, notificationId) {
  const { studentProfileId, divisionId, admissionBatch } = await resolveStudentScope(userId);

  const notifRes = await db.query(
    `SELECT sn.*, s.code AS subject_code, s.name AS subject_name, s.semester AS subject_semester,
            u.name AS actor_name
     FROM student_notifications sn
     LEFT JOIN subjects s ON s.id = sn.subject_id
     LEFT JOIN users u ON u.id = sn.actor_user_id
     WHERE sn.id = $1
       AND sn.student_profile_id = $2
       AND (sn.subject_id IS NULL OR ${sqlParamBatchMatches(3, 's.admission_batch')})`,
    [notificationId, studentProfileId, admissionBatch]
  );

  if (notifRes.rowCount === 0) {
    throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
  }
  const notif = notifRes.rows[0];

  if (notif.category === 'MARKS') {
    const approvalRes = await db.query(
      `SELECT id, status, reviewed_at
       FROM subject_ce_approvals
       WHERE subject_id = $1 AND division_id = $2 AND status = 'APPROVED'
       ORDER BY reviewed_at DESC NULLS LAST, id DESC
       LIMIT 1`,
      [notif.subject_id, divisionId || null]
    );
    if (approvalRes.rowCount === 0) {
      throw new AppError(
        403,
        'MARKS_NOT_APPROVED',
        'Internal marks become visible only after HOD approval.'
      );
    }
  }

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
  const [subjRes, sheetRes, compMarksRes, attRes] = await Promise.all([
    db.query(
      `SELECT id, code, name, semester, course_type, has_practical, ce_max, see_max, total_marks
       FROM subjects WHERE id = $1`,
      [notif.subject_id]
    ),
    db.query(
      `SELECT fss.*, u.name AS faculty_name
       FROM faculty_score_sheets fss
       JOIN users u ON u.id = fss.faculty_id
       WHERE ($1::int IS NOT NULL AND fss.allocation_id = $1)
          OR ($1::int IS NULL AND fss.subject_id = $2)
       ORDER BY fss.updated_at DESC
       LIMIT 1`,
      [allocationId || null, notif.subject_id]
    ),
    db.query(
      `SELECT component_key, raw_value
       FROM student_subject_component_marks
       WHERE student_profile_id = $1 AND subject_id = $2`,
      [studentProfileId, notif.subject_id]
    ),
    db.query(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'P')::int AS present_classes,
         COUNT(*) FILTER (WHERE status IN ('P', 'A'))::int AS total_classes
       FROM attendance_records
       WHERE student_profile_id = $1 AND subject_id = $2`,
      [studentProfileId, notif.subject_id]
    ),
  ]);

  const subjectRow = subjRes.rows[0];
  const sheet = sheetRes.rows[0];
  const marks = {};
  for (const r of compMarksRes.rows) {
    marks[r.component_key] = r.raw_value || '';
  }

  const present = Number(attRes.rows[0]?.present_classes || 0);
  const total = Number(attRes.rows[0]?.total_classes || 0);
  const attPct = total > 0 ? Math.round((present * 100) / total) : 0;

  let fields;
  let calc;
  let subjectType;
  let subjectTotal;
  let ceMax;

  if (subjectRow) {
    const profileCode = resolveProfileCode(subjectRow);
    const { profile, components } = await loadAssessmentProfile(db, profileCode);
    fields = extractInputFields(components);
    calc = evaluateProfileScore(marks, components, attPct, subjectRow.ce_max);
    subjectType = subjectRow.has_practical ? 'practical' : 'theory';
    subjectTotal = Number(subjectRow.total_marks);
    ceMax = Number(subjectRow.ce_max || profile.ceMax);
  } else {
    subjectType = sheet?.subject_type || notif.payload?.subjectType || 'theory';
    subjectTotal = Number(sheet?.subject_total || notif.payload?.subjectTotal || 100);
    fields = activeFieldsFor(subjectType, subjectTotal);
    calc = calcSubjectBreakdown(marks, fields, attPct);
    ceMax = calc.internalMax;
  }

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
      ceMax,
      sheetStatus: 'APPROVED',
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
  notifyMarksApproved,
  notifyMarksForSheet,
  notifyAttendanceAlertIfNeeded,
  notifyMaterialUploaded,
  listStudentNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  getStudentNotificationDetail,
};
