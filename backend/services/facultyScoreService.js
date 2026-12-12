const db = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { recordAudit } = require('../utils/audit');
const { sqlBatchMatches } = require('../utils/batchScope');
const {
  resolveProfileCode,
  validateProfileConfig,
  validateProfileAgainstSubject,
  parseMarkNum,
  isInvalidCell,
  attendanceMarksFromSlabs,
  extractInputFields,
  evaluateProfileScore,
  loadAssessmentProfile,
  loadAssessmentProfilesMap,
} = require('./assessmentProfileService');
const { notifyMarksForSheet } = require('./notificationService');

function normalizeScoreValue(raw) {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  let str = String(raw).trim().toUpperCase();
  if (str === '') return null;
  if (str === 'A') str = 'AB';
  if (str === 'AB') return str;
  if (!/^\d{1,2}(\.\d)?$/.test(str)) {
    throw new AppError(400, 'INVALID_SCORE_FORMAT', `Invalid mark value "${raw}". Use a number or AB.`);
  }
  return str;
}

async function loadOwnedAllocation(client, facultyUserId, allocationId) {
  const res = await client.query(
    `SELECT ca.id AS allocation_id, ca.academic_year_id, ca.term_id, ca.faculty_id, ca.subject_id,
            ca.division_id, ca.teaching_group_id,
            t.term_type, t.is_active AS term_is_active, tay.label AS term_academic_year_label,
            s.code AS subject_code, s.name AS subject_name, s.department_id, s.semester,
            s.credits, s.is_elective, s.course_type,
            s.lecture_credits, s.practical_credits, s.lecture_hours, s.practical_hours,
            s.has_practical, s.ce_max, s.see_max, s.total_marks,
            s.admission_batch, s.source_document,
            p.code AS program_code, p.name AS program_name,
            d.name AS division_name, d.admission_batch AS division_admission_batch,
            tg.code AS teaching_group_code, tg.group_type AS teaching_group_type,
            fss.id AS sheet_id, fss.subject_type, fss.subject_total, fss.status AS sheet_status,
            fss.edit_count, fss.submitted_at, fss.updated_at AS sheet_updated_at
     FROM class_allocations ca
     JOIN subjects s ON s.id = ca.subject_id
     JOIN divisions d ON d.id = ca.division_id
     JOIN programs p ON p.id = d.program_id
     LEFT JOIN academic_terms t ON t.id = ca.term_id
     LEFT JOIN academic_years tay ON tay.id = t.academic_year_id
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
  const [profilesMap, res] = await Promise.all([
    loadAssessmentProfilesMap(db),
    db.query(
      `SELECT ca.id AS allocation_id, ca.academic_year_id, ca.term_id, ca.subject_id, ca.division_id,
              ca.teaching_group_id,
              t.term_type, t.is_active AS term_is_active, tay.label AS term_academic_year_label,
              s.code AS subject_code, s.name AS subject_name, s.semester,
              s.credits, s.is_elective, s.course_type,
              s.lecture_credits, s.practical_credits, s.lecture_hours, s.practical_hours,
              s.has_practical, s.ce_max, s.see_max, s.total_marks,
              s.admission_batch, s.source_document,
              p.code AS program_code, p.name AS program_name,
              d.name AS division_name, d.admission_batch AS division_admission_batch,
              tg.code AS teaching_group_code, tg.group_type AS teaching_group_type,
              fss.id AS sheet_id,
              COALESCE(fss.status, 'DRAFT') AS status,
              COALESCE(fss.edit_count, 0) AS edit_count,
              fss.submitted_at,
              (SELECT COUNT(*)::int
               FROM student_profiles sp
               JOIN users u ON u.id = sp.user_id
               WHERE sp.division_id = ca.division_id
                 AND u.is_active = TRUE
                 AND (ca.teaching_group_id IS NULL OR sp.teaching_group_id = ca.teaching_group_id)
                 AND ${sqlBatchMatches('sp.admission_batch', 's.admission_batch')}
              ) AS student_count
       FROM class_allocations ca
       JOIN subjects s ON s.id = ca.subject_id
       JOIN divisions d ON d.id = ca.division_id
       JOIN programs p ON p.id = d.program_id
       LEFT JOIN academic_terms t ON t.id = ca.term_id
       LEFT JOIN academic_years tay ON tay.id = t.academic_year_id
       LEFT JOIN teaching_groups tg ON tg.id = ca.teaching_group_id
       LEFT JOIN faculty_score_sheets fss ON fss.allocation_id = ca.id
       WHERE ca.faculty_id = $1
       ORDER BY COALESCE(t.is_active, FALSE) DESC, tay.label DESC NULLS LAST,
                t.term_type ASC NULLS LAST, s.semester ASC, s.code ASC, d.name ASC`,
      [facultyUserId]
    ),
  ]);

  const subjects = res.rows.map((r) => {
    const profileCode = resolveProfileCode(r);
    const loaded = profilesMap.get(profileCode);
    if (!loaded) {
      throw new AppError(400, 'PROFILE_NOT_FOUND', `Assessment profile "${profileCode}" is missing.`);
    }
    validateProfileAgainstSubject(r, loaded.profile, loaded.components);

    return {
      allocationId: r.allocation_id,
      subjectId: r.subject_id,
      code: r.subject_code,
      name: r.subject_name,
      semester: r.semester,
      termId: r.term_id || null,
      termType: r.term_type || null,
      termLabel: r.term_type ? `${r.term_type === 'ODD' ? 'Odd' : 'Even'} term` : null,
      termIsActive: Boolean(r.term_is_active),
      termAcademicYearLabel: r.term_academic_year_label || null,
      programCode: r.program_code,
      divisionName: r.division_name,
      admissionBatch: r.admission_batch || null,
      sourceDocument: r.source_document || null,
      teachingGroupCode: r.teaching_group_code || null,
      teachingGroupType: r.teaching_group_type || null,
      courseType: r.course_type,
      credits: Number(r.credits),
      lectureCredits: Number(r.lecture_credits),
      practicalCredits: Number(r.practical_credits),
      lectureHours: Number(r.lecture_hours),
      practicalHours: Number(r.practical_hours),
      hasPractical: Boolean(r.has_practical),
      type: r.has_practical ? 'practical' : 'theory',
      ceMax: Number(r.ce_max),
      seeMax: Number(r.see_max),
      totalMarks: Number(r.total_marks),
      total: Number(r.total_marks),
      profileCode: loaded.profile.code,
      profileLabel: loaded.profile.label,
      status: r.status,
      locked: r.status === 'SUBMITTED',
      editCount: Number(r.edit_count || 0),
      submittedAt: r.submitted_at,
      studentCount: Number(r.student_count || 0),
    };
  });

  return { subjects };
}

async function fetchSubjectMarksByStudent(client, subjectId, studentIds) {
  const byStudent = new Map();
  if (!studentIds.length) return byStudent;

  const res = await client.query(
    `SELECT m.student_profile_id, m.component_key, m.raw_value, m.updated_at,
            u.name AS updated_by_name
     FROM student_subject_component_marks m
     LEFT JOIN users u ON u.id = m.updated_by
     WHERE m.subject_id = $1 AND m.student_profile_id = ANY($2::int[])`,
    [subjectId, studentIds]
  );

  for (const row of res.rows) {
    if (!byStudent.has(row.student_profile_id)) {
      byStudent.set(row.student_profile_id, { marks: {}, meta: {} });
    }
    const bucket = byStudent.get(row.student_profile_id);
    const val = row.raw_value === undefined || row.raw_value === null || row.raw_value === '' ? null : row.raw_value;
    bucket.marks[row.component_key] = val;
    bucket.meta[row.component_key] = {
      status: val !== null ? 'ENTERED' : 'PENDING',
      updatedBy: row.updated_by_name || null,
      updatedAt: row.updated_at || null,
    };
  }
  return byStudent;
}

function buildComponentSummary(inputFields, students) {
  return inputFields.map((f) => {
    let enteredCount = 0;
    let lastEditedBy = null;
    let lastEditedAt = null;
    let latestTs = 0;

    for (const st of students) {
      const val = st.marks?.[f.k];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        enteredCount += 1;
      }
      const meta = st.meta?.[f.k];
      if (meta?.updatedAt && meta?.updatedBy) {
        const ts = new Date(meta.updatedAt).getTime();
        if (ts >= latestTs) {
          latestTs = ts;
          lastEditedBy = meta.updatedBy;
          lastEditedAt = meta.updatedAt;
        }
      }
    }

    const totalCount = students.length;
    const pendingCount = Math.max(0, totalCount - enteredCount);
    const status =
      totalCount > 0 && pendingCount === 0
        ? 'ENTERED'
        : enteredCount > 0
          ? 'PARTIAL'
          : 'PENDING';

    return {
      key: f.k,
      label: f.label,
      max: f.max,
      enteredCount,
      pendingCount,
      totalCount,
      status,
      lastEditedBy,
      lastEditedAt,
    };
  });
}

async function getScoreSheetDetail(facultyUserId, allocationId) {
  const alloc = await loadOwnedAllocation(db, facultyUserId, allocationId);
  const profileCode = resolveProfileCode(alloc);
  const { profile, components } = await loadAssessmentProfile(db, profileCode);
  validateProfileAgainstSubject(alloc, profile, components);

  // Any faculty covering the student (division or lab batch) can edit all components.
  const inputFields = extractInputFields(components);
  const status = alloc.sheet_status || 'DRAFT';

  const studentsRes = await db.query(
    `SELECT sp.id AS student_profile_id, sp.roll_number, u.name AS student_name,
            COUNT(ar.id) FILTER (WHERE ar.status = 'P')::int AS present_classes,
            COUNT(ar.id) FILTER (WHERE ar.status IN ('P', 'A'))::int AS total_classes
     FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     LEFT JOIN attendance_records ar
       ON ar.student_profile_id = sp.id AND ar.subject_id = $1
     WHERE sp.division_id = $2
       AND u.is_active = TRUE
       AND ($3::int IS NULL OR sp.teaching_group_id = $3)
       AND ${sqlBatchMatches('sp.admission_batch', '$4::text')}
     GROUP BY sp.id, sp.roll_number, u.name
     ORDER BY sp.roll_number ASC`,
    [alloc.subject_id, alloc.division_id, alloc.teaching_group_id, alloc.admission_batch || null]
  );

  const studentIds = studentsRes.rows.map((r) => r.student_profile_id);
  const storedByStudent = await fetchSubjectMarksByStudent(db, alloc.subject_id, studentIds);

  const students = studentsRes.rows.map((r) => {
    const present = Number(r.present_classes || 0);
    const total = Number(r.total_classes || 0);
    const attPct = total > 0 ? Math.round((present * 100) / total) : 0;
    const stored = storedByStudent.get(r.student_profile_id) || { marks: {}, meta: {} };

    const marks = {};
    const meta = {};
    for (const f of inputFields) {
      const val = stored.marks[f.k] ?? null;
      marks[f.k] = val;
      meta[f.k] = stored.meta[f.k] || {
        status: val !== null ? 'ENTERED' : 'PENDING',
        updatedBy: null,
        updatedAt: null,
      };
    }

    const calc = evaluateProfileScore(marks, components, attPct, alloc.ce_max);

    return {
      studentProfileId: r.student_profile_id,
      roll: r.roll_number,
      name: r.student_name,
      att: attPct,
      attClasses: { present, total },
      marks,
      meta,
      calc,
    };
  });

  const componentSummary = buildComponentSummary(inputFields, students);
  const allComplete = students.length > 0 && students.every((st) => st.calc.isComplete);

  return {
    subject: {
      allocationId: alloc.allocation_id,
      subjectId: alloc.subject_id,
      code: alloc.subject_code,
      name: alloc.subject_name,
      semester: alloc.semester,
      termId: alloc.term_id || null,
      termType: alloc.term_type || null,
      termLabel: alloc.term_type ? `${alloc.term_type === 'ODD' ? 'Odd' : 'Even'} term` : null,
      termIsActive: Boolean(alloc.term_is_active),
      termAcademicYearLabel: alloc.term_academic_year_label || null,
      programCode: alloc.program_code,
      divisionName: alloc.division_name,
      admissionBatch: alloc.admission_batch || null,
      sourceDocument: alloc.source_document || null,
      teachingGroupCode: alloc.teaching_group_code || null,
      teachingGroupType: alloc.teaching_group_type || null,
      courseType: alloc.course_type,
      credits: Number(alloc.credits),
      lectureCredits: Number(alloc.lecture_credits),
      practicalCredits: Number(alloc.practical_credits),
      lectureHours: Number(alloc.lecture_hours),
      practicalHours: Number(alloc.practical_hours),
      hasPractical: Boolean(alloc.has_practical),
      type: alloc.has_practical ? 'practical' : 'theory',
      ceMax: Number(alloc.ce_max),
      seeMax: Number(alloc.see_max),
      totalMarks: Number(alloc.total_marks),
      total: Number(alloc.total_marks),
      profileCode: profile.code,
      profileLabel: profile.label,
      components,
      inputFields,
      componentSummary,
      allComplete,
      status,
      locked: status === 'SUBMITTED',
      editCount: Number(alloc.edit_count || 0),
      submittedAt: alloc.submitted_at,
    },
    students,
  };
}

async function upsertScoreSheetAndEntries(client, facultyUserId, allocationId, body, nextStatus, ipAddress = null) {
  const alloc = await loadOwnedAllocation(client, facultyUserId, allocationId);

  if (alloc.sheet_status === 'SUBMITTED') {
    throw new AppError(409, 'SHEET_LOCKED', 'Submitted score sheet is locked. Click "Edit marks again" first.');
  }

  const profileCode = resolveProfileCode(alloc);
  const { profile, components } = await loadAssessmentProfile(client, profileCode);
  validateProfileAgainstSubject(alloc, profile, components);

  const inputFields = extractInputFields(components);
  const fieldByKey = new Map(inputFields.map((f) => [f.k, f]));
  const rawEntries = Array.isArray(body.entries) ? body.entries : [];

  const [actorRes, eligibleRes] = await Promise.all([
    client.query('SELECT name FROM users WHERE id = $1', [facultyUserId]),
    client.query(
      `SELECT sp.id, sp.roll_number, u.name AS student_name,
              COUNT(ar.id) FILTER (WHERE ar.status = 'P')::int AS present_classes,
              COUNT(ar.id) FILTER (WHERE ar.status IN ('P', 'A'))::int AS total_classes
       FROM student_profiles sp
       JOIN users u ON u.id = sp.user_id
       LEFT JOIN attendance_records ar
         ON ar.student_profile_id = sp.id AND ar.subject_id = $1
       WHERE sp.division_id = $2
         AND u.is_active = TRUE
         AND ($3::int IS NULL OR sp.teaching_group_id = $3)
         AND ${sqlBatchMatches('sp.admission_batch', '$4::text')}
       GROUP BY sp.id, sp.roll_number, u.name
       ORDER BY sp.roll_number ASC`,
      [alloc.subject_id, alloc.division_id, alloc.teaching_group_id, alloc.admission_batch || null]
    ),
  ]);

  const actorName = actorRes.rows[0]?.name || 'Faculty';
  const eligibleMap = new Map();
  for (const r of eligibleRes.rows) {
    const present = Number(r.present_classes || 0);
    const total = Number(r.total_classes || 0);
    const attPct = total > 0 ? Math.round((present * 100) / total) : 0;
    eligibleMap.set(r.id, { roll: r.roll_number, name: r.student_name, attPct });
  }

  const studentIds = [...eligibleMap.keys()];
  const storedByStudent = await fetchSubjectMarksByStudent(client, alloc.subject_id, studentIds);
  const previousMarksMap = new Map();
  for (const [sid, bucket] of storedByStudent.entries()) {
    previousMarksMap.set(sid, { ...bucket.marks });
  }

  const normalizedEntries = rawEntries.map((item) => {
    const studentProfileId = Number(item?.studentProfileId);
    const studentInfo = eligibleMap.get(studentProfileId);
    if (!studentInfo) {
      throw new AppError(400, 'STUDENT_NOT_IN_CLASS', `Student ${studentProfileId} is not enrolled in this subject.`);
    }

    const existing = previousMarksMap.get(studentProfileId) || {};
    const incomingMarksObj = item?.marks && typeof item.marks === 'object' ? item.marks : {};
    const touchedMarks = {};
    const mergedMarks = { ...existing };

    // Partial save: update ONLY component keys explicitly sent in this payload.
    for (const f of inputFields) {
      if (!Object.prototype.hasOwnProperty.call(incomingMarksObj, f.k)) continue;
      if (incomingMarksObj[f.k] === undefined) continue;

      const val = normalizeScoreValue(incomingMarksObj[f.k]);
      if (val !== null && isInvalidCell(val, f.max)) {
        throw new AppError(
          400,
          'INVALID_MARKS',
          `${studentInfo.name} (${studentInfo.roll}): ${f.label} mark (${val}) exceeds maximum (${f.max}).`
        );
      }
      touchedMarks[f.k] = val;
      mergedMarks[f.k] = val;
    }

    const score = evaluateProfileScore(mergedMarks, components, studentInfo.attPct, alloc.ce_max);
    if (score.rawTotal > Number(alloc.ce_max)) {
      throw new AppError(
        400,
        'CE_TOTAL_EXCEEDED',
        `${studentInfo.name} (${studentInfo.roll}): CE total (${score.rawTotal}) exceeds subject CE max (${alloc.ce_max}).`
      );
    }

    return { studentProfileId, studentInfo, touchedMarks, cleanMarks: mergedMarks, mergedMarks };
  });

  // For SUBMITTED, every eligible student covered by this allocation must have all components entered (zero Pending).
  if (nextStatus === 'SUBMITTED') {
    const mergedByStudent = new Map(normalizedEntries.map((e) => [e.studentProfileId, e.mergedMarks]));
    for (const [sid, studentInfo] of eligibleMap.entries()) {
      const effectiveMarks = mergedByStudent.get(sid) || previousMarksMap.get(sid) || {};
      const finalScore = evaluateProfileScore(effectiveMarks, components, studentInfo.attPct, alloc.ce_max);
      if (!finalScore.isComplete) {
        const missingLabels = finalScore.pendingKeys.map((k) => fieldByKey.get(k)?.label || k).join(', ');
        throw new AppError(
          400,
          'INCOMPLETE_SCORE_RECORD',
          `${studentInfo.name} (${studentInfo.roll}) has Partial CE (${finalScore.pendingCount} pending: ${missingLabels}). All components must be entered before submitting for HOD verification.`
        );
      }
    }
  }

  const derivedType = alloc.has_practical ? 'practical' : 'theory';
  const derivedTotal = Number(alloc.total_marks);
  const submittedAt = nextStatus === 'SUBMITTED' ? new Date().toISOString() : null;
  const submittedBy = nextStatus === 'SUBMITTED' ? facultyUserId : null;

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
      derivedType,
      derivedTotal,
      nextStatus,
      submittedAt,
      submittedBy,
    ]
  );

  const sheetId = sheetRes.rows[0].id;
  let componentChangeCount = 0;

  // Store once per student per subject per component; never touch omitted keys,
  // and write an audit_logs entry for every component value change.
  for (const entry of normalizedEntries) {
    const prevForStudent = previousMarksMap.get(entry.studentProfileId) || {};
    for (const [key, newVal] of Object.entries(entry.touchedMarks)) {
      const oldVal = prevForStudent[key] ?? null;
      if (oldVal === newVal) continue;

      const upsertRes = await client.query(
        `INSERT INTO student_subject_component_marks
           (student_profile_id, subject_id, academic_year_id, component_key, raw_value,
            updated_by, source_allocation_id, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
         ON CONFLICT (student_profile_id, subject_id, component_key) DO UPDATE
           SET raw_value = EXCLUDED.raw_value,
               academic_year_id = COALESCE(EXCLUDED.academic_year_id, student_subject_component_marks.academic_year_id),
               updated_by = EXCLUDED.updated_by,
               source_allocation_id = EXCLUDED.source_allocation_id,
               updated_at = NOW()
         RETURNING id`,
        [
          entry.studentProfileId,
          alloc.subject_id,
          alloc.academic_year_id,
          key,
          newVal,
          facultyUserId,
          alloc.allocation_id,
        ]
      );

      componentChangeCount += 1;
      await recordAudit(client, {
        actorUserId: facultyUserId,
        actorRole: 'FACULTY',
        action: 'COMPONENT_MARK_CHANGED',
        entityType: 'student_subject_component_marks',
        entityId: upsertRes.rows[0].id,
        details: {
          departmentId: alloc.department_id,
          allocationId,
          subjectId: alloc.subject_id,
          subjectCode: alloc.subject_code,
          studentProfileId: entry.studentProfileId,
          studentRoll: entry.studentInfo.roll,
          studentName: entry.studentInfo.name,
          componentKey: key,
          componentLabel: fieldByKey.get(key)?.label || key,
          oldValue: oldVal,
          newValue: newVal,
          actorName,
        },
        ipAddress,
      });
    }
  }

  return {
    alloc,
    sheetId,
    profile,
    components,
    inputFields,
    subjectType: derivedType,
    subjectTotal: derivedTotal,
    ceMax: Number(alloc.ce_max),
    entryCount: normalizedEntries.length,
    componentChangeCount,
    normalizedEntries,
    previousMarksMap,
  };
}

async function saveScoreDraft(facultyUserId, allocationId, body, ipAddress = null) {
  await db.withTransaction(async (client) => {
    const res = await upsertScoreSheetAndEntries(client, facultyUserId, allocationId, body, 'DRAFT', ipAddress);
    await recordAudit(client, {
      actorUserId: facultyUserId,
      actorRole: 'FACULTY',
      action: 'SCORES_DRAFT_SAVED',
      entityType: 'faculty_score_sheet',
      entityId: res.sheetId,
      details: {
        departmentId: res.alloc.department_id,
        allocationId,
        profileCode: res.profile.code,
        ceMax: res.ceMax,
        entryCount: res.entryCount,
        componentChangeCount: res.componentChangeCount,
      },
      ipAddress,
    });
  });
  return getScoreSheetDetail(facultyUserId, allocationId);
}

async function saveAndNotifyScoreDraft(facultyUserId, allocationId, body, ipAddress = null) {
  let notifiedCount = 0;
  await db.withTransaction(async (client) => {
    const res = await upsertScoreSheetAndEntries(client, facultyUserId, allocationId, body, 'DRAFT', ipAddress);
    notifiedCount = await notifyMarksForSheet(client, {
      actorUserId: facultyUserId,
      alloc: res.alloc,
      sheetId: res.sheetId,
      subjectType: res.subjectType,
      subjectTotal: res.subjectTotal,
      profileCode: res.profile.code,
      ceMax: res.ceMax,
      fields: res.inputFields,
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
        profileCode: res.profile.code,
        ceMax: res.ceMax,
        entryCount: res.entryCount,
        componentChangeCount: res.componentChangeCount,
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
    const res = await upsertScoreSheetAndEntries(client, facultyUserId, allocationId, body, 'SUBMITTED', ipAddress);
    notifiedCount = await notifyMarksForSheet(client, {
      actorUserId: facultyUserId,
      alloc: res.alloc,
      sheetId: res.sheetId,
      subjectType: res.subjectType,
      subjectTotal: res.subjectTotal,
      profileCode: res.profile.code,
      ceMax: res.ceMax,
      fields: res.inputFields,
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
        profileCode: res.profile.code,
        ceMax: res.ceMax,
        entryCount: res.entryCount,
        componentChangeCount: res.componentChangeCount,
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
  resolveProfileCode,
  validateProfileConfig,
  validateProfileAgainstSubject,
  attendanceMarksFromSlabs,
  extractInputFields,
  evaluateProfileScore,
  loadAssessmentProfile,
  loadAssessmentProfilesMap,
  parseMarkNum,
  isInvalidCell,
  normalizeScoreValue,
  listAssignedScoreSubjects,
  getScoreSheetDetail,
  upsertScoreSheetAndEntries,
  saveScoreDraft,
  saveAndNotifyScoreDraft,
  submitScoreSheet,
  reopenScoreSheet,
};
