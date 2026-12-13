const db = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { normalizeBatch, sqlParamBatchMatches } = require('../utils/batchScope');
const {
  resolveProfileCode,
  extractInputFields,
  evaluateProfileScore,
  loadAssessmentProfilesMap,
} = require('./assessmentProfileService');

const FAIL_GRADES = new Set(['F', 'FF', 'AB', 'ABSENT', 'I', 'W']);

function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function summarizeCourses(courses) {
  let creditsOffered = 0;
  let creditsEarned = 0;
  let gradePoints = 0;
  let creditPoints = 0;
  let backlog = 0;

  for (const course of courses) {
    const credits = Number(course.credits) || 0;
    const gradePoint = Number(course.gradePoint) || 0;

    creditsOffered += credits;
    creditPoints += Number(course.creditPoints) || 0;
    gradePoints += gradePoint;

    const failed = FAIL_GRADES.has(String(course.grade).toUpperCase()) || gradePoint === 0;
    if (failed) backlog += 1;
    else creditsEarned += credits;
  }

  return {
    creditsOffered,
    creditsEarned,
    gradePoints,
    creditPoints,
    sgpa: creditsOffered ? round2(creditPoints / creditsOffered) : 0,
    backlog,
  };
}

function parseSemester(value) {
  const match = String(value || '').match(/(\d+)/);
  if (!match) return null;
  const semester = Number(match[1]);
  return Number.isInteger(semester) && semester >= 1 && semester <= 12 ? semester : null;
}

async function fetchStudentProfile(userId) {
  const result = await db.query(
    `SELECT
       sp.id,
       sp.roll_number,
       sp.semester,
       sp.program_id,
       sp.division_id,
       sp.teaching_group_id,
       sp.admission_batch,
       u.name,
       u.email,
       p.code AS program_code,
       p.name AS program_name,
       p.total_semesters,
       dep.code AS department_code,
       dep.name AS department_name,
       d.name AS division_name,
       d.admission_batch AS division_admission_batch,
       tg.code AS teaching_group_code,
       ay.label AS academic_year_label,
       to_char(ay.starts_on, 'YYYY-MM-DD') AS academic_year_starts_on,
       to_char(ay.ends_on, 'YYYY-MM-DD') AS academic_year_ends_on
     FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     JOIN programs p ON p.id = sp.program_id
     JOIN departments dep ON dep.id = p.department_id
     LEFT JOIN divisions d ON d.id = sp.division_id
     LEFT JOIN teaching_groups tg ON tg.id = sp.teaching_group_id
     LEFT JOIN academic_years ay ON ay.id = d.academic_year_id
     WHERE sp.user_id = $1`,
    [userId]
  );

  const row = result.rows[0];
  if (!row) {
    throw new AppError(404, 'STUDENT_PROFILE_NOT_FOUND', 'No student profile is linked to this account.');
  }
  return row;
}

function serializeProfile(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    rollNumber: row.roll_number,
    program: row.program_code,
    programName: row.program_name,
    department: row.department_code,
    departmentName: row.department_name,
    semester: row.semester,
    totalSemesters: row.total_semesters,
    division: row.division_name || null,
    admissionBatch: normalizeBatch(row.admission_batch),
    teachingGroup: row.teaching_group_code || null,
    academicYear: row.academic_year_label || null,
    academicYearStartsOn: row.academic_year_starts_on,
    academicYearEndsOn: row.academic_year_ends_on,
  };
}

async function resolveTerm(profile) {
  if (profile.academic_year_label) {
    return {
      label: profile.academic_year_label,
      startsOn: profile.academic_year_starts_on,
      endsOn: profile.academic_year_ends_on,
    };
  }

  const result = await db.query(
    `SELECT label, to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on
     FROM academic_years
     WHERE is_active = TRUE
     LIMIT 1`
  );
  const row = result.rows[0];
  if (!row) return null;
  return { label: row.label, startsOn: row.starts_on, endsOn: row.ends_on };
}

function computeStartYear(semester, term) {
  const fallbackYear = new Date().getFullYear();
  const academicYearStart = term?.startsOn ? Number(term.startsOn.slice(0, 4)) : fallbackYear;
  return academicYearStart - Math.floor((semester - 1) / 2);
}

async function getProfile(userId) {
  const profile = await fetchStudentProfile(userId);
  return { student: serializeProfile(profile) };
}

async function getAttendance(userId) {
  const profile = await fetchStudentProfile(userId);
  const studentBatch = normalizeBatch(profile.admission_batch);

  const recordsRes = await db.query(
    `SELECT
       sub.semester AS sem,
       to_char(ar.attendance_date, 'YYYY-MM-DD') AS date,
       sub.code AS course,
       ar.status
     FROM attendance_records ar
     JOIN subjects sub ON sub.id = ar.subject_id
     WHERE ar.student_profile_id = $1
       AND ${sqlParamBatchMatches(2, 'sub.admission_batch')}
     ORDER BY ar.attendance_date, sub.code`,
    [profile.id, studentBatch]
  );

  const term = await resolveTerm(profile);

  return {
    student: serializeProfile(profile),
    semester: profile.semester,
    startYear: computeStartYear(profile.semester, term),
    term,
    records: recordsRes.rows,
  };
}

function emptyResultsPayload() {
  return {
    filters: {
      years: [],
      semesters: [],
      sessions: [],
      selected: { year: null, semester: null, semesterNumber: null, session: null },
    },
    result: null,
  };
}

async function getResultsForProfile(profile, filters = {}) {
  const resultsRes = await db.query(
    `SELECT
       er.id,
       er.semester,
       er.session_label,
       er.status,
       to_char(er.declared_on, 'YYYY-MM-DD') AS declared_on,
       er.extra_credits,
       er.academic_year_id,
       ay.label AS year_label,
       ay.starts_on
     FROM exam_results er
     LEFT JOIN academic_years ay ON ay.id = er.academic_year_id
     WHERE er.student_profile_id = $1
     ORDER BY COALESCE(ay.starts_on, DATE '1900-01-01'), er.semester, er.declared_on NULLS FIRST, er.id`,
    [profile.id]
  );

  if (resultsRes.rows.length === 0) return emptyResultsPayload();

  const ids = resultsRes.rows.map((row) => row.id);
  const coursesRes = await db.query(
    `SELECT
       exam_result_id,
       course_code AS code,
       course_title AS title,
       grade_point AS "gradePoint",
       grade,
       credits,
       credit_points AS "creditPoints"
     FROM exam_result_courses
     WHERE exam_result_id = ANY($1::int[])
     ORDER BY course_code`,
    [ids]
  );

  const coursesByResult = new Map();
  for (const course of coursesRes.rows) {
    const list = coursesByResult.get(course.exam_result_id) || [];
    list.push({
      code: course.code,
      title: course.title,
      gradePoint: Number(course.gradePoint),
      grade: course.grade,
      credits: Number(course.credits),
      creditPoints: Number(course.creditPoints),
    });
    coursesByResult.set(course.exam_result_id, list);
  }

  const allResults = resultsRes.rows.map((row) => ({
    ...row,
    yearKey: row.year_label || 'Unknown',
    courses: coursesByResult.get(row.id) || [],
  }));

  const yearOrder = new Map();
  for (const result of allResults) {
    const timestamp = result.starts_on ? new Date(result.starts_on).getTime() : 0;
    yearOrder.set(result.yearKey, Math.max(yearOrder.get(result.yearKey) || 0, timestamp));
  }
  const years = [...yearOrder.keys()].sort((a, b) => yearOrder.get(b) - yearOrder.get(a));

  const requestedYear = typeof filters.year === 'string' && years.includes(filters.year) ? filters.year : null;
  const selectedYear = requestedYear || years[0];
  const yearResults = allResults.filter((result) => result.yearKey === selectedYear);

  const semesterNumbers = [...new Set(yearResults.map((result) => result.semester))].sort((a, b) => a - b);
  const requestedSemester = parseSemester(filters.semester);
  const selectedSemester =
    requestedSemester && semesterNumbers.includes(requestedSemester)
      ? requestedSemester
      : semesterNumbers[semesterNumbers.length - 1];

  const semesterResults = yearResults.filter((result) => result.semester === selectedSemester);
  const sessions = [...new Set(semesterResults.map((result) => result.session_label))];
  const requestedSession =
    typeof filters.session === 'string' && sessions.includes(filters.session) ? filters.session : null;
  const selectedSession = requestedSession || sessions[sessions.length - 1];

  const selectedResult =
    semesterResults.find((result) => result.session_label === selectedSession) ||
    semesterResults[semesterResults.length - 1];

  if (!selectedResult) return emptyResultsPayload();

  const progressiveResults = allResults.slice(0, allResults.indexOf(selectedResult) + 1);
  let runningCredits = 0;
  let runningCreditPoints = 0;
  const progressive = {
    creditsOffered: 0,
    creditsEarned: 0,
    gradePoints: 0,
    creditPoints: 0,
    backlog: 0,
  };
  const semesters = [];

  for (const result of progressiveResults) {
    const summary = summarizeCourses(result.courses);
    runningCredits += summary.creditsOffered;
    runningCreditPoints += summary.creditPoints;
    progressive.creditsOffered += summary.creditsOffered;
    progressive.creditsEarned += summary.creditsEarned;
    progressive.gradePoints += summary.gradePoints;
    progressive.creditPoints += summary.creditPoints;
    progressive.backlog += summary.backlog;

    semesters.push({
      sem: result.semester,
      sgpa: summary.sgpa,
      cgpa: runningCredits ? round2(runningCreditPoints / runningCredits) : null,
    });
  }

  progressive.cgpa = progressive.creditsOffered
    ? round2(progressive.creditPoints / progressive.creditsOffered)
    : 0;

  return {
    filters: {
      years,
      semesters: semesterNumbers.map((semester) => `Semester ${semester}`),
      sessions,
      selected: {
        year: selectedYear,
        semester: `Semester ${selectedSemester}`,
        semesterNumber: selectedSemester,
        session: selectedSession,
      },
    },
    result: {
      semester: selectedResult.semester,
      declaredOn: selectedResult.declared_on,
      status: selectedResult.status,
      extraCredits: Number(selectedResult.extra_credits) || 0,
      courses: selectedResult.courses,
      current: summarizeCourses(selectedResult.courses),
      progressive,
      semesters,
    },
  };
}

async function getResults(userId, filters = {}) {
  const profile = await fetchStudentProfile(userId);
  return getResultsForProfile(profile, filters);
}

async function getOverview(userId) {
  const profile = await fetchStudentProfile(userId);
  const studentBatch = normalizeBatch(profile.admission_batch);

  const attendanceRes = await db.query(
    `SELECT
       (COUNT(*) FILTER (WHERE ar.status IN ('P', 'A')))::int AS total,
       (COUNT(*) FILTER (WHERE ar.status = 'P'))::int AS attended,
       (COUNT(DISTINCT ar.subject_id))::int AS courses
     FROM attendance_records ar
     JOIN subjects sub ON sub.id = ar.subject_id
     WHERE ar.student_profile_id = $1
       AND sub.semester = $2
       AND ${sqlParamBatchMatches(3, 'sub.admission_batch')}`,
    [profile.id, profile.semester, studentBatch]
  );

  const attendance = attendanceRes.rows[0] || { total: 0, attended: 0, courses: 0 };
  const overallPct = attendance.total
    ? Math.round((attendance.attended / attendance.total) * 100)
    : null;

  const resultsPayload = await getResultsForProfile(profile, {});

  const materialsRes = await db.query(
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE sm.semester = $2)::int AS current_sem_count,
       COUNT(*) FILTER (WHERE sm.semester < $2)::int AS prev_sem_count
     FROM study_materials sm
     JOIN subjects s ON s.id = sm.subject_id
     WHERE sm.program_id = $1
       AND sm.semester <= $2
       AND ${sqlParamBatchMatches(3, 's.admission_batch')}`,
    [profile.program_id, profile.semester, studentBatch]
  );
  const materialsCounts = materialsRes.rows[0] || { total: 0, current_sem_count: 0, prev_sem_count: 0 };

  return {
    student: serializeProfile(profile),
    attendance: {
      semester: profile.semester,
      courses: attendance.courses,
      attended: attendance.attended,
      total: attendance.total,
      overallPct,
      aboveThreshold: overallPct === null ? null : overallPct >= 75,
    },
    results: resultsPayload.result
      ? {
          semester: resultsPayload.result.semester,
          sgpa: resultsPayload.result.current.sgpa,
          cgpa: resultsPayload.result.progressive.cgpa,
          status: resultsPayload.result.status,
          declaredOn: resultsPayload.result.declaredOn,
        }
      : null,
    materials: {
      currentSemester: Number(profile.semester),
      total: Number(materialsCounts.total || 0),
      currentSemesterCount: Number(materialsCounts.current_sem_count || 0),
      previousSemestersCount: Number(materialsCounts.prev_sem_count || 0),
    },
  };
}

async function getInternalMarks(userId) {
  const profile = await fetchStudentProfile(userId);
  const studentBatch = normalizeBatch(profile.admission_batch);
  if (!profile.division_id) {
    return { student: serializeProfile(profile), subjects: [] };
  }

  const [approvalsRes, profilesMap] = await Promise.all([
    db.query(
      `SELECT sca.id AS approval_id, sca.subject_id, sca.division_id, sca.term_id,
              sca.status, sca.reviewed_at,
              s.code AS subject_code, s.name AS subject_name, s.semester,
              s.credits, s.course_type, s.has_practical, s.ce_max, s.see_max, s.total_marks,
              t.term_type, ay.label AS academic_year_label,
              rev.name AS reviewed_by_name
       FROM subject_ce_approvals sca
       JOIN subjects s ON s.id = sca.subject_id
       JOIN academic_terms t ON t.id = sca.term_id
       LEFT JOIN academic_years ay ON ay.id = COALESCE(sca.academic_year_id, t.academic_year_id)
       LEFT JOIN users rev ON rev.id = sca.reviewed_by
       WHERE sca.division_id = $1
         AND sca.status = 'APPROVED'
         AND ${sqlParamBatchMatches(2, 's.admission_batch')}
       ORDER BY s.semester DESC, t.term_type ASC, s.code ASC`,
      [profile.division_id, studentBatch]
    ),
    loadAssessmentProfilesMap(db),
  ]);

  if (approvalsRes.rows.length === 0) {
    return { student: serializeProfile(profile), subjects: [] };
  }

  const subjectIds = approvalsRes.rows.map((r) => r.subject_id);
  const [marksRes, attRes] = await Promise.all([
    db.query(
      `SELECT subject_id, component_key, raw_value
       FROM student_subject_component_marks
       WHERE student_profile_id = $1 AND subject_id = ANY($2::int[])`,
      [profile.id, subjectIds]
    ),
    db.query(
      `SELECT subject_id,
              COUNT(*) FILTER (WHERE status = 'P')::int AS present_classes,
              COUNT(*) FILTER (WHERE status IN ('P', 'A'))::int AS total_classes
       FROM attendance_records
       WHERE student_profile_id = $1 AND subject_id = ANY($2::int[])
       GROUP BY subject_id`,
      [profile.id, subjectIds]
    ),
  ]);

  const marksBySubject = new Map();
  for (const r of marksRes.rows) {
    if (!marksBySubject.has(r.subject_id)) marksBySubject.set(r.subject_id, {});
    marksBySubject.get(r.subject_id)[r.component_key] = r.raw_value ?? null;
  }

  const attBySubject = new Map();
  for (const r of attRes.rows) {
    const present = Number(r.present_classes || 0);
    const total = Number(r.total_classes || 0);
    attBySubject.set(r.subject_id, total > 0 ? Math.round((present * 100) / total) : 0);
  }

  const subjects = approvalsRes.rows.map((row) => {
    const profileCode = resolveProfileCode(row);
    const loaded = profilesMap.get(profileCode);
    const components = loaded?.components || [];
    const fields = extractInputFields(components);
    const marks = marksBySubject.get(row.subject_id) || {};
    const attPct = attBySubject.get(row.subject_id) || 0;
    const calc = evaluateProfileScore(marks, components, attPct, row.ce_max);

    return {
      approvalId: row.approval_id,
      subjectId: row.subject_id,
      subjectCode: row.subject_code,
      subjectName: row.subject_name,
      semester: row.semester,
      credits: Number(row.credits),
      courseType: row.course_type,
      hasPractical: Boolean(row.has_practical),
      ceMax: Number(row.ce_max),
      seeMax: Number(row.see_max),
      totalMarks: Number(row.total_marks),
      termId: row.term_id,
      termType: row.term_type,
      academicYearLabel: row.academic_year_label || null,
      status: row.status,
      reviewedByName: row.reviewed_by_name || null,
      reviewedAt: row.reviewed_at || null,
      attPct,
      fields,
      marks,
      calc,
    };
  });

  return { student: serializeProfile(profile), subjects };
}

module.exports = {
  getAttendance,
  getInternalMarks,
  getOverview,
  getProfile,
  getResults,
  summarizeCourses,
  parseSemester,
};
