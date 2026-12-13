const crypto = require('node:crypto');
const db = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { recordAudit } = require('../utils/audit');
const { matchesBatch, sqlBatchMatches } = require('../utils/batchScope');
const { resolveDepartmentId } = require('./hodFacultyService');
const { notifyAttendanceAlertIfNeeded } = require('./notificationService');

const EARTH_RADIUS_METERS = 6371000;
const VALID_STATUSES = new Set(['P', 'A', 'NA']);

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

/** Computes straight-line surface distance between two GPS coordinates in meters. */
function haversineDistanceMeters(lat1, lng1, lat2, lng2) {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c * 10) / 10;
}

function parseCoordinate(value, min, max, label) {
  if (value === null || value === undefined || value === '') {
    throw new AppError(400, 'INVALID_COORDINATES', `${label} is required.`);
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    throw new AppError(400, 'INVALID_COORDINATES', `${label} must be between ${min} and ${max}.`);
  }
  return Math.round(num * 1000000) / 1000000;
}

function signBucket(sessionId, qrSecret, bucket) {
  return crypto
    .createHmac('sha256', String(qrSecret))
    .update(`${sessionId}:${bucket}`)
    .digest('base64url')
    .slice(0, 12);
}

/** Generates a rotating opaque QR payload without exposing student or location PII. */
function buildQrToken(sessionId, qrSecret, rotationSeconds = 15, nowMs = Date.now()) {
  const stepMs = Math.max(5, Number(rotationSeconds || 15)) * 1000;
  const bucket = Math.floor(nowMs / stepMs);
  const sig = signBucket(sessionId, qrSecret, bucket);
  const nextRotateAt = (bucket + 1) * stepMs;
  return {
    token: `EDUQR1.${sessionId}.${bucket}.${sig}`,
    bucket,
    rotationSeconds: Math.round(stepMs / 1000),
    expiresInSeconds: Math.max(1, Math.ceil((nextRotateAt - nowMs) / 1000)),
    nextRotateAt: new Date(nextRotateAt).toISOString(),
  };
}

function parseQrToken(rawToken) {
  const trimmed = String(rawToken || '').trim();
  const parts = trimmed.split('.');
  if (parts.length !== 4 || parts[0] !== 'EDUQR1') {
    throw new AppError(400, 'INVALID_QR', 'Invalid QR attendance code format.');
  }
  const sessionId = Number(parts[1]);
  const bucket = Number(parts[2]);
  const sig = parts[3];
  if (!Number.isInteger(sessionId) || sessionId <= 0 || !Number.isInteger(bucket) || bucket < 0 || !sig) {
    throw new AppError(400, 'INVALID_QR', 'Invalid QR attendance code.');
  }
  return { sessionId, bucket, sig };
}

function verifyQrToken(rawToken, sessionId, qrSecret, rotationSeconds = 15, nowMs = Date.now()) {
  const parsed = parseQrToken(rawToken);
  if (parsed.sessionId !== Number(sessionId) || !qrSecret) return false;

  const stepMs = Math.max(5, Number(rotationSeconds || 15)) * 1000;
  const currentBucket = Math.floor(nowMs / stepMs);
  const allowedBuckets = [currentBucket, currentBucket - 1];

  for (const candidate of allowedBuckets) {
    if (candidate < 0 || parsed.bucket !== candidate) continue;
    const expected = signBucket(sessionId, qrSecret, candidate);
    const a = Buffer.from(parsed.sig);
    const b = Buffer.from(expected);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }
  return false;
}

function hashDeviceId(deviceId, sessionId) {
  const clean = String(deviceId || '').trim();
  if (clean.length < 8) {
    throw new AppError(400, 'DEVICE_ID_REQUIRED', 'A valid device identifier is required for QR attendance.');
  }
  const pepper = process.env.JWT_SECRET || 'edu-erp-device-lock';
  return crypto.createHash('sha256').update(`${pepper}:${sessionId}:${clean}`).digest('hex');
}

function formatLocalDate(value = new Date()) {
  if (value instanceof Date) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(value || '').slice(0, 10);
}

function formatSessionSummary(row) {
  const now = Date.now();
  const expired = Boolean(row.expires_at && new Date(row.expires_at).getTime() <= now);
  const effectiveStatus = row.status === 'ACTIVE' && expired && row.mode === 'QR' ? 'CLOSED' : row.status;
  return {
    id: row.id,
    departmentId: row.department_id,
    allocationId: row.allocation_id,
    timetableSlotId: row.timetable_slot_id || null,
    slotDayOfWeek: row.slot_day_of_week ? Number(row.slot_day_of_week) : null,
    slotStartTime: row.slot_start_time ? String(row.slot_start_time).slice(0, 5) : null,
    slotEndTime: row.slot_end_time ? String(row.slot_end_time).slice(0, 5) : null,
    slotRoomCode: row.slot_room_code || null,
    academicYearId: row.academic_year_id,
    subjectId: row.subject_id,
    subjectCode: row.subject_code,
    subjectName: row.subject_name,
    divisionId: row.division_id,
    divisionName: row.division_name,
    semester: row.semester,
    programCode: row.program_code,
    teachingGroupId: row.teaching_group_id,
    teachingGroupCode: row.teaching_group_code || null,
    facultyUserId: row.faculty_user_id,
    facultyName: row.faculty_name,
    sessionDate: formatLocalDate(row.session_date),
    mode: row.mode,
    status: effectiveStatus,
    requireLocation: Boolean(row.require_location),
    centerLat: row.center_lat !== null && row.center_lat !== undefined ? Number(row.center_lat) : null,
    centerLng: row.center_lng !== null && row.center_lng !== undefined ? Number(row.center_lng) : null,
    radiusMeters: Number(row.radius_meters || 150),
    qrRotationSeconds: Number(row.qr_rotation_seconds || 15),
    startedAt: row.started_at,
    expiresAt: row.expires_at,
    closedAt: row.closed_at,
    notes: row.notes || null,
    presentCount: Number(row.present_count || 0),
    absentCount: Number(row.absent_count || 0),
    totalMarked: Number(row.total_marked || 0),
    rosterCount: row.roster_count !== undefined && row.roster_count !== null ? Number(row.roster_count) : null,
  };
}

function formatGeofence(dept) {
  return {
    departmentId: dept.id,
    departmentCode: dept.code,
    departmentName: dept.name,
    campusLat: dept.campus_lat !== null ? Number(dept.campus_lat) : null,
    campusLng: dept.campus_lng !== null ? Number(dept.campus_lng) : null,
    geoRadiusMeters: Number(dept.geo_radius_meters || 150),
  };
}

function formatTimetablePeriodRow(r) {
  return {
    id: r.id,
    allocationId: r.allocation_id,
    academicYearId: r.academic_year_id,
    subjectId: r.subject_id,
    subjectCode: r.subject_code,
    subjectName: r.subject_name,
    semester: r.semester,
    programCode: r.program_code,
    divisionId: r.division_id,
    divisionName: r.division_name,
    teachingGroupId: r.teaching_group_id,
    teachingGroupCode: r.teaching_group_code || null,
    facultyUserId: r.faculty_id,
    facultyName: r.faculty_name,
    facultyCode: r.faculty_code || null,
    dayOfWeek: Number(r.day_of_week),
    startTime: String(r.start_time).slice(0, 5),
    endTime: String(r.end_time).slice(0, 5),
    roomCode: r.room_code,
    slotType: r.slot_type,
    status: r.status,
  };
}

async function resolveFacultyScope(facultyUserId) {
  const res = await db.query(
    `SELECT fp.department_id, d.id, d.code, d.name, d.campus_lat, d.campus_lng, d.geo_radius_meters
     FROM faculty_profiles fp
     JOIN departments d ON d.id = fp.department_id
     WHERE fp.user_id = $1`,
    [facultyUserId]
  );
  if (res.rowCount === 0) {
    throw new AppError(403, 'FACULTY_PROFILE_MISSING', 'No faculty profile is linked to this account.');
  }
  const row = res.rows[0];
  return {
    actorUserId: facultyUserId,
    actorRole: 'FACULTY',
    departmentId: row.department_id,
    ownerOnly: true,
    departmentRow: row,
  };
}

async function resolveHodScope(hodUserId) {
  const departmentId = await resolveDepartmentId(hodUserId);
  return {
    actorUserId: hodUserId,
    actorRole: 'HOD',
    departmentId,
    ownerOnly: false,
  };
}

async function getAttendanceOverview(hodUserId) {
  const departmentId = await resolveDepartmentId(hodUserId);

  const [deptRes, allocRes, slotsRes, sessionsRes, defaultersRes] = await Promise.all([
    db.query(
      `SELECT id, code, name, campus_lat, campus_lng, geo_radius_meters
       FROM departments WHERE id = $1`,
      [departmentId]
    ),
    db.query(
      `SELECT ca.id, ca.academic_year_id, ay.label AS academic_year_label,
              ca.faculty_id, u.name AS faculty_name, fp.short_code AS faculty_code,
              ca.subject_id, s.code AS subject_code, s.name AS subject_name, s.semester,
              p.code AS program_code,
              ca.division_id, d.name AS division_name,
              ca.teaching_group_id, tg.code AS teaching_group_code,
              ca.room_code
       FROM class_allocations ca
       JOIN subjects s ON s.id = ca.subject_id
       JOIN divisions d ON d.id = ca.division_id
       JOIN programs p ON p.id = d.program_id
       JOIN users u ON u.id = ca.faculty_id
       LEFT JOIN faculty_profiles fp ON fp.user_id = u.id
       LEFT JOIN teaching_groups tg ON tg.id = ca.teaching_group_id
       LEFT JOIN academic_years ay ON ay.id = ca.academic_year_id
       WHERE s.department_id = $1
         AND ca.is_active = TRUE
       ORDER BY s.semester ASC, s.code ASC, d.name ASC`,
      [departmentId]
    ),
    db.query(
      `SELECT ts.*, p.code AS program_code, d.name AS division_name,
              tg.code AS teaching_group_code, s.code AS subject_code, s.name AS subject_name,
              u.name AS faculty_name, fp.short_code AS faculty_code
       FROM timetable_slots ts
       JOIN programs p ON p.id = ts.program_id
       JOIN divisions d ON d.id = ts.division_id
       JOIN subjects s ON s.id = ts.subject_id
       JOIN users u ON u.id = ts.faculty_id
       LEFT JOIN faculty_profiles fp ON fp.user_id = u.id
       LEFT JOIN teaching_groups tg ON tg.id = ts.teaching_group_id
       WHERE ts.department_id = $1
       ORDER BY ts.day_of_week ASC, ts.start_time ASC`,
      [departmentId]
    ),
    db.query(
      `SELECT ats.*,
              ts.day_of_week AS slot_day_of_week, ts.start_time AS slot_start_time,
              ts.end_time AS slot_end_time, ts.room_code AS slot_room_code,
              s.code AS subject_code, s.name AS subject_name, s.admission_batch AS subject_admission_batch,
              d.name AS division_name, d.semester, p.code AS program_code,
              tg.code AS teaching_group_code,
              u.name AS faculty_name,
              COUNT(ass.id) FILTER (WHERE ass.status = 'P')::int AS present_count,
              COUNT(ass.id) FILTER (WHERE ass.status = 'A')::int AS absent_count,
              COUNT(ass.id)::int AS total_marked,
              (SELECT COUNT(*)::int
               FROM student_profiles sp
               JOIN users su ON su.id = sp.user_id
               WHERE sp.division_id = ats.division_id
                 AND su.is_active = TRUE
                 AND (ats.teaching_group_id IS NULL OR sp.teaching_group_id = ats.teaching_group_id)
                 AND ${sqlBatchMatches('sp.admission_batch', 's.admission_batch')}) AS roster_count
       FROM attendance_sessions ats
       LEFT JOIN timetable_slots ts ON ts.id = ats.timetable_slot_id
       JOIN subjects s ON s.id = ats.subject_id
       JOIN divisions d ON d.id = ats.division_id
       JOIN programs p ON p.id = d.program_id
       JOIN users u ON u.id = ats.faculty_user_id
       LEFT JOIN teaching_groups tg ON tg.id = ats.teaching_group_id
       LEFT JOIN attendance_session_scans ass ON ass.session_id = ats.id
       WHERE ats.department_id = $1
       GROUP BY ats.id, ts.id, s.id, d.id, p.id, tg.id, u.id
       ORDER BY ats.started_at DESC
       LIMIT 20`,
      [departmentId]
    ),
    db.query(
      `SELECT sp.id AS student_profile_id, sp.roll_number, u.name AS student_name,
              d.name AS division_name, sp.semester AS semester,
              COUNT(*) FILTER (WHERE ar.status = 'P')::int AS present_classes,
              COUNT(*) FILTER (WHERE ar.status IN ('P', 'A'))::int AS total_classes
       FROM student_profiles sp
       JOIN users u ON u.id = sp.user_id
       JOIN programs p ON p.id = sp.program_id
       LEFT JOIN divisions d ON d.id = sp.division_id
       JOIN attendance_records ar ON ar.student_profile_id = sp.id
       JOIN subjects s ON s.id = ar.subject_id
       WHERE p.department_id = $1
         AND u.is_active = TRUE
         AND ${sqlBatchMatches('sp.admission_batch', 's.admission_batch')}
       GROUP BY sp.id, sp.roll_number, u.name, d.name, sp.semester
       HAVING COUNT(*) FILTER (WHERE ar.status IN ('P', 'A')) > 0
          AND (COUNT(*) FILTER (WHERE ar.status = 'P')::numeric * 100.0 /
               NULLIF(COUNT(*) FILTER (WHERE ar.status IN ('P', 'A')), 0)) < 75.0
       ORDER BY (COUNT(*) FILTER (WHERE ar.status = 'P')::numeric /
                 NULLIF(COUNT(*) FILTER (WHERE ar.status IN ('P', 'A')), 0)) ASC
       LIMIT 25`,
      [departmentId]
    ),
  ]);

  return {
    geofence: formatGeofence(deptRes.rows[0]),
    timetableSlots: slotsRes.rows.map(formatTimetablePeriodRow),
    allocations: allocRes.rows.map((r) => ({
      id: r.id,
      academicYearId: r.academic_year_id,
      academicYearLabel: r.academic_year_label,
      facultyUserId: r.faculty_id,
      facultyName: r.faculty_name,
      facultyCode: r.faculty_code,
      subjectId: r.subject_id,
      subjectCode: r.subject_code,
      subjectName: r.subject_name,
      semester: r.semester,
      programCode: r.program_code,
      divisionId: r.division_id,
      divisionName: r.division_name,
      teachingGroupId: r.teaching_group_id,
      teachingGroupCode: r.teaching_group_code,
      roomCode: r.room_code,
    })),
    sessions: sessionsRes.rows.map(formatSessionSummary),
    defaulters: defaultersRes.rows.map((r) => {
      const present = Number(r.present_classes || 0);
      const total = Number(r.total_classes || 0);
      return {
        studentProfileId: r.student_profile_id,
        rollNumber: r.roll_number,
        studentName: r.student_name,
        divisionName: r.division_name || '—',
        semester: r.semester,
        present,
        total,
        percent: total ? Math.round((present * 1000) / total) / 10 : 0,
      };
    }),
  };
}

async function getFacultyAttendanceWorkspace(facultyUserId) {
  const scope = await resolveFacultyScope(facultyUserId);

  const [slotsRes, allocRes, sessionsRes] = await Promise.all([
    db.query(
      `SELECT ts.*, p.code AS program_code, d.name AS division_name,
              tg.code AS teaching_group_code, s.code AS subject_code, s.name AS subject_name,
              u.name AS faculty_name, fp.short_code AS faculty_code
       FROM timetable_slots ts
       JOIN programs p ON p.id = ts.program_id
       JOIN divisions d ON d.id = ts.division_id
       JOIN subjects s ON s.id = ts.subject_id
       JOIN users u ON u.id = ts.faculty_id
       LEFT JOIN class_allocations ca ON ca.id = ts.allocation_id
       LEFT JOIN faculty_profiles fp ON fp.user_id = u.id
       LEFT JOIN teaching_groups tg ON tg.id = ts.teaching_group_id
       WHERE ts.faculty_id = $1
         AND ts.status = 'PUBLISHED'
         AND (ts.allocation_id IS NULL OR ca.is_active = TRUE)
       ORDER BY ts.day_of_week ASC, ts.start_time ASC`,
      [facultyUserId]
    ),
    db.query(
      `SELECT ca.id, ca.academic_year_id, ay.label AS academic_year_label,
              ca.faculty_id, u.name AS faculty_name, fp.short_code AS faculty_code,
              ca.subject_id, s.code AS subject_code, s.name AS subject_name, s.semester,
              p.code AS program_code,
              ca.division_id, d.name AS division_name,
              ca.teaching_group_id, tg.code AS teaching_group_code,
              ca.room_code
       FROM class_allocations ca
       JOIN subjects s ON s.id = ca.subject_id
       JOIN divisions d ON d.id = ca.division_id
       JOIN programs p ON p.id = d.program_id
       JOIN users u ON u.id = ca.faculty_id
       LEFT JOIN faculty_profiles fp ON fp.user_id = u.id
       LEFT JOIN teaching_groups tg ON tg.id = ca.teaching_group_id
       LEFT JOIN academic_years ay ON ay.id = ca.academic_year_id
       WHERE ca.faculty_id = $1
         AND ca.is_active = TRUE
       ORDER BY s.semester ASC, s.code ASC`,
      [facultyUserId]
    ),
    db.query(
      `SELECT ats.*,
              ts.day_of_week AS slot_day_of_week, ts.start_time AS slot_start_time,
              ts.end_time AS slot_end_time, ts.room_code AS slot_room_code,
              s.code AS subject_code, s.name AS subject_name, s.admission_batch AS subject_admission_batch,
              d.name AS division_name, d.semester, p.code AS program_code,
              tg.code AS teaching_group_code,
              u.name AS faculty_name,
              COUNT(ass.id) FILTER (WHERE ass.status = 'P')::int AS present_count,
              COUNT(ass.id) FILTER (WHERE ass.status = 'A')::int AS absent_count,
              COUNT(ass.id)::int AS total_marked,
              (SELECT COUNT(*)::int
               FROM student_profiles sp
               JOIN users su ON su.id = sp.user_id
               WHERE sp.division_id = ats.division_id
                 AND su.is_active = TRUE
                 AND (ats.teaching_group_id IS NULL OR sp.teaching_group_id = ats.teaching_group_id)
                 AND ${sqlBatchMatches('sp.admission_batch', 's.admission_batch')}) AS roster_count
       FROM attendance_sessions ats
       LEFT JOIN timetable_slots ts ON ts.id = ats.timetable_slot_id
       JOIN subjects s ON s.id = ats.subject_id
       JOIN divisions d ON d.id = ats.division_id
       JOIN programs p ON p.id = d.program_id
       JOIN users u ON u.id = ats.faculty_user_id
       LEFT JOIN teaching_groups tg ON tg.id = ats.teaching_group_id
       LEFT JOIN attendance_session_scans ass ON ass.session_id = ats.id
       WHERE ats.faculty_user_id = $1
       GROUP BY ats.id, ts.id, s.id, d.id, p.id, tg.id, u.id
       ORDER BY ats.started_at DESC
       LIMIT 20`,
      [facultyUserId]
    ),
  ]);

  return {
    geofence: formatGeofence(scope.departmentRow),
    timetableSlots: slotsRes.rows.map(formatTimetablePeriodRow),
    allocations: allocRes.rows.map((r) => ({
      id: r.id,
      academicYearId: r.academic_year_id,
      academicYearLabel: r.academic_year_label,
      facultyUserId: r.faculty_id,
      facultyName: r.faculty_name,
      facultyCode: r.faculty_code,
      subjectId: r.subject_id,
      subjectCode: r.subject_code,
      subjectName: r.subject_name,
      semester: r.semester,
      programCode: r.program_code,
      divisionId: r.division_id,
      divisionName: r.division_name,
      teachingGroupId: r.teaching_group_id,
      teachingGroupCode: r.teaching_group_code,
      roomCode: r.room_code,
    })),
    sessions: sessionsRes.rows.map(formatSessionSummary),
  };
}

async function updateDepartmentGeofence(hodUserId, body, ipAddress = null) {
  const departmentId = await resolveDepartmentId(hodUserId);
  const campusLat = parseCoordinate(body.campusLat, -90, 90, 'Campus latitude');
  const campusLng = parseCoordinate(body.campusLng, -180, 180, 'Campus longitude');
  const radius = Number(body.geoRadiusMeters ?? 150);
  if (!Number.isInteger(radius) || radius < 20 || radius > 5000) {
    throw new AppError(400, 'INVALID_RADIUS', 'Radius must be an integer between 20 and 5000 meters.');
  }

  return db.withTransaction(async (client) => {
    const res = await client.query(
      `UPDATE departments
       SET campus_lat = $2, campus_lng = $3, geo_radius_meters = $4, updated_at = NOW()
       WHERE id = $1
       RETURNING id, code, name, campus_lat, campus_lng, geo_radius_meters`,
      [departmentId, campusLat, campusLng, radius]
    );
    await recordAudit(client, {
      actorUserId: hodUserId,
      actorRole: 'HOD',
      action: 'DEPARTMENT_GEOFENCE_UPDATED',
      entityType: 'department',
      entityId: departmentId,
      details: { departmentId, campusLat, campusLng, geoRadiusMeters: radius },
      ipAddress,
    });
    return formatGeofence(res.rows[0]);
  });
}

async function resolveLaunchTarget(client, scope, body) {
  const timetableSlotId = body.timetableSlotId ? Number(body.timetableSlotId) : null;
  const allocationId = body.allocationId ? Number(body.allocationId) : null;

  if (timetableSlotId) {
    const res = scope.ownerOnly
      ? await client.query(
          `SELECT ts.*, ca.is_active AS allocation_is_active, dept.campus_lat, dept.campus_lng, dept.geo_radius_meters
           FROM timetable_slots ts
           JOIN departments dept ON dept.id = ts.department_id
           LEFT JOIN class_allocations ca ON ca.id = ts.allocation_id
           WHERE ts.id = $1 AND ts.faculty_id = $2 AND ts.status = 'PUBLISHED'`,
          [timetableSlotId, scope.actorUserId]
        )
      : await client.query(
          `SELECT ts.*, ca.is_active AS allocation_is_active, dept.campus_lat, dept.campus_lng, dept.geo_radius_meters
           FROM timetable_slots ts
           JOIN departments dept ON dept.id = ts.department_id
           LEFT JOIN class_allocations ca ON ca.id = ts.allocation_id
           WHERE ts.id = $1 AND ts.department_id = $2`,
          [timetableSlotId, scope.departmentId]
        );
    if (res.rowCount === 0) {
      throw new AppError(404, 'SLOT_NOT_FOUND', 'Published timetable slot not found for your scope.');
    }
    const slot = res.rows[0];
    if (slot.allocation_id && slot.allocation_is_active === false) {
      throw new AppError(
        409,
        'ALLOCATION_ENDED',
        'The class assignment linked to this timetable slot has ended.'
      );
    }
    return {
      departmentId: slot.department_id,
      allocationId: slot.allocation_id,
      timetableSlotId: slot.id,
      academicYearId: slot.academic_year_id,
      subjectId: slot.subject_id,
      divisionId: slot.division_id,
      teachingGroupId: slot.teaching_group_id,
      campusLat: slot.campus_lat,
      campusLng: slot.campus_lng,
      geoRadiusMeters: slot.geo_radius_meters,
    };
  }

  if (!Number.isInteger(allocationId) || allocationId <= 0) {
    throw new AppError(400, 'INVALID_ALLOCATION', 'Please choose a timetable period or class allocation.');
  }

  const allocRes = scope.ownerOnly
    ? await client.query(
        `SELECT ca.*, s.department_id, dept.campus_lat, dept.campus_lng, dept.geo_radius_meters
         FROM class_allocations ca
         JOIN subjects s ON s.id = ca.subject_id
         JOIN departments dept ON dept.id = s.department_id
         WHERE ca.id = $1 AND ca.faculty_id = $2`,
        [allocationId, scope.actorUserId]
      )
    : await client.query(
        `SELECT ca.*, s.department_id, dept.campus_lat, dept.campus_lng, dept.geo_radius_meters
         FROM class_allocations ca
         JOIN subjects s ON s.id = ca.subject_id
         JOIN departments dept ON dept.id = s.department_id
         WHERE ca.id = $1 AND s.department_id = $2`,
        [allocationId, scope.departmentId]
      );

  if (allocRes.rowCount === 0) {
    throw new AppError(404, 'ALLOCATION_NOT_FOUND', 'Class allocation not found for your account.');
  }
  const alloc = allocRes.rows[0];
  if (alloc.is_active === false) {
    throw new AppError(
      409,
      'ALLOCATION_ENDED',
      'This class assignment has ended. Only active assignments can start attendance sessions.'
    );
  }
  return {
    departmentId: alloc.department_id,
    allocationId: alloc.id,
    timetableSlotId: null,
    academicYearId: alloc.academic_year_id,
    subjectId: alloc.subject_id,
    divisionId: alloc.division_id,
    teachingGroupId: alloc.teaching_group_id,
    campusLat: alloc.campus_lat,
    campusLng: alloc.campus_lng,
    geoRadiusMeters: alloc.geo_radius_meters,
  };
}

async function startSessionForScope(scope, body, ipAddress = null) {
  const mode = String(body.mode || 'QR').toUpperCase();
  if (mode !== 'QR' && mode !== 'MANUAL') {
    throw new AppError(400, 'INVALID_MODE', 'Mode must be QR or MANUAL.');
  }

  const sessionDate =
    typeof body.sessionDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.sessionDate)
      ? body.sessionDate
      : formatLocalDate(new Date());

  const requireLocation = mode === 'QR' ? body.requireLocation !== false : false;
  const durationMinutes = body.durationMinutes !== undefined ? Number(body.durationMinutes) : 15;
  if (!Number.isInteger(durationMinutes) || durationMinutes < 2 || durationMinutes > 180) {
    throw new AppError(400, 'INVALID_DURATION', 'Duration must be between 2 and 180 minutes.');
  }

  const rotationSeconds = body.qrRotationSeconds !== undefined ? Number(body.qrRotationSeconds) : 15;
  if (!Number.isInteger(rotationSeconds) || rotationSeconds < 5 || rotationSeconds > 120) {
    throw new AppError(400, 'INVALID_ROTATION', 'QR rotation interval must be between 5 and 120 seconds.');
  }

  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 255) : null;

  const createdId = await db.withTransaction(async (client) => {
    const target = await resolveLaunchTarget(client, scope, body);

    let centerLat = null;
    let centerLng = null;
    const radiusMeters = Number(body.radiusMeters ?? target.geoRadiusMeters ?? 150);

    if (!Number.isInteger(radiusMeters) || radiusMeters < 20 || radiusMeters > 5000) {
      throw new AppError(400, 'INVALID_RADIUS', 'Radius must be between 20 and 5000 meters.');
    }

    if (requireLocation) {
      const rawLat =
        body.centerLat !== undefined && body.centerLat !== '' && body.centerLat !== null
          ? body.centerLat
          : target.campusLat;
      const rawLng =
        body.centerLng !== undefined && body.centerLng !== '' && body.centerLng !== null
          ? body.centerLng
          : target.campusLng;

      if (rawLat === null || rawLat === undefined || rawLng === null || rawLng === undefined) {
        throw new AppError(
          400,
          'LOCATION_REQUIRED',
          'Capture or enter classroom GPS latitude & longitude before starting a GPS-verified QR session.'
        );
      }
      centerLat = parseCoordinate(rawLat, -90, 90, 'Classroom latitude');
      centerLng = parseCoordinate(rawLng, -180, 180, 'Classroom longitude');
    } else if (body.centerLat && body.centerLng) {
      centerLat = parseCoordinate(body.centerLat, -90, 90, 'Classroom latitude');
      centerLng = parseCoordinate(body.centerLng, -180, 180, 'Classroom longitude');
    }

    const qrSecret = mode === 'QR' ? crypto.randomBytes(32).toString('hex') : null;
    const expiresAt = mode === 'QR' ? new Date(Date.now() + durationMinutes * 60000).toISOString() : null;

    const insertRes = await client.query(
      `INSERT INTO attendance_sessions
         (department_id, allocation_id, timetable_slot_id, academic_year_id, subject_id, division_id,
          teaching_group_id, faculty_user_id, session_date, mode, status,
          qr_secret, qr_rotation_seconds, require_location, center_lat, center_lng,
          radius_meters, expires_at, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'ACTIVE', $11, $12, $13, $14, $15, $16, $17, $18)
       RETURNING id`,
      [
        target.departmentId,
        target.allocationId,
        target.timetableSlotId,
        target.academicYearId,
        target.subjectId,
        target.divisionId,
        target.teachingGroupId,
        scope.actorUserId,
        sessionDate,
        mode,
        qrSecret,
        rotationSeconds,
        requireLocation,
        centerLat,
        centerLng,
        radiusMeters,
        expiresAt,
        notes,
      ]
    );

    const sessionId = insertRes.rows[0].id;
    await recordAudit(client, {
      actorUserId: scope.actorUserId,
      actorRole: scope.actorRole,
      action: 'ATTENDANCE_SESSION_STARTED',
      entityType: 'attendance_session',
      entityId: sessionId,
      details: {
        departmentId: target.departmentId,
        allocationId: target.allocationId,
        timetableSlotId: target.timetableSlotId,
        mode,
        sessionDate,
        requireLocation,
        radiusMeters,
      },
      ipAddress,
    });

    return sessionId;
  });

  return getSessionDetailForScope(scope, createdId);
}

async function getSessionDetailForScope(scope, sessionId) {
  const scopeFilter = scope.ownerOnly ? 'ats.faculty_user_id = $2' : 'ats.department_id = $2';
  const scopeParam = scope.ownerOnly ? scope.actorUserId : scope.departmentId;

  const sessionRes = await db.query(
    `SELECT ats.*,
            ts.day_of_week AS slot_day_of_week, ts.start_time AS slot_start_time,
            ts.end_time AS slot_end_time, ts.room_code AS slot_room_code,
            s.code AS subject_code, s.name AS subject_name, s.admission_batch AS subject_admission_batch,
            d.name AS division_name, d.semester, p.code AS program_code,
            tg.code AS teaching_group_code,
            u.name AS faculty_name
     FROM attendance_sessions ats
     LEFT JOIN timetable_slots ts ON ts.id = ats.timetable_slot_id
     JOIN subjects s ON s.id = ats.subject_id
     JOIN divisions d ON d.id = ats.division_id
     JOIN programs p ON p.id = d.program_id
     JOIN users u ON u.id = ats.faculty_user_id
     LEFT JOIN teaching_groups tg ON tg.id = ats.teaching_group_id
     WHERE ats.id = $1 AND ${scopeFilter}`,
    [sessionId, scopeParam]
  );

  if (sessionRes.rowCount === 0) {
    throw new AppError(404, 'SESSION_NOT_FOUND', 'Attendance session not found.');
  }

  const row = sessionRes.rows[0];
  const formatted = formatSessionSummary(row);

  if (row.status === 'ACTIVE' && formatted.status === 'CLOSED') {
    await db.query(
      `UPDATE attendance_sessions SET status = 'CLOSED', closed_at = NOW() WHERE id = $1 AND status = 'ACTIVE'`,
      [row.id]
    );
  }

  const rosterRes = await db.query(
    `SELECT sp.id AS student_profile_id, sp.roll_number, u.name AS student_name, u.email,
            ass.status AS session_status, ass.marked_via, ass.distance_meters, ass.scanned_at,
            ar.status AS day_status
     FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     LEFT JOIN attendance_session_scans ass
       ON ass.session_id = $1 AND ass.student_profile_id = sp.id
     LEFT JOIN attendance_records ar
       ON ar.student_profile_id = sp.id AND ar.subject_id = $2 AND ar.attendance_date = $3
     WHERE sp.division_id = $4
       AND u.is_active = TRUE
       AND ($5::int IS NULL OR sp.teaching_group_id = $5)
       AND ${sqlBatchMatches('sp.admission_batch', '$6::text')}
     ORDER BY sp.roll_number ASC`,
    [row.id, row.subject_id, formatted.sessionDate, row.division_id, row.teaching_group_id, row.subject_admission_batch || null]
  );

  const roster = rosterRes.rows.map((r) => ({
    studentProfileId: r.student_profile_id,
    rollNumber: r.roll_number,
    studentName: r.student_name,
    email: r.email,
    status: r.session_status || r.day_status || null,
    markedVia: r.marked_via || null,
    distanceMeters: r.distance_meters !== null && r.distance_meters !== undefined ? Number(r.distance_meters) : null,
    scannedAt: r.scanned_at || null,
  }));

  formatted.presentCount = roster.filter((r) => r.status === 'P').length;
  formatted.absentCount = roster.filter((r) => r.status === 'A').length;
  formatted.totalMarked = roster.filter((r) => r.status !== null).length;
  formatted.rosterCount = roster.length;

  const qr =
    !scope.ownerOnly
      ? null
      : formatted.mode === 'QR' && formatted.status === 'ACTIVE' && row.qr_secret
        ? buildQrToken(row.id, row.qr_secret, row.qr_rotation_seconds)
        : null;

  return { session: formatted, roster, qr };
}

async function closeSessionForScope(scope, sessionId, { markUnscannedAbsent = false } = {}, ipAddress = null) {
  const scopeFilter = scope.ownerOnly ? 'ats.faculty_user_id = $2' : 'ats.department_id = $2';
  const scopeParam = scope.ownerOnly ? scope.actorUserId : scope.departmentId;

  await db.withTransaction(async (client) => {
    const res = await client.query(
      `SELECT ats.*, s.admission_batch AS subject_admission_batch
       FROM attendance_sessions ats
       JOIN subjects s ON s.id = ats.subject_id
       WHERE ats.id = $1 AND ${scopeFilter}
       FOR UPDATE OF ats`,
      [sessionId, scopeParam]
    );
    if (res.rowCount === 0) {
      throw new AppError(404, 'SESSION_NOT_FOUND', 'Attendance session not found.');
    }
    const session = res.rows[0];

    await client.query(
      `UPDATE attendance_sessions
       SET status = 'CLOSED', closed_at = COALESCE(closed_at, NOW()), closed_by = $2
       WHERE id = $1`,
      [sessionId, scope.actorUserId]
    );

    let autoAbsentCount = 0;
    if (markUnscannedAbsent) {
      const missingRes = await client.query(
        `SELECT sp.id AS student_profile_id
         FROM student_profiles sp
         JOIN users u ON u.id = sp.user_id
         WHERE sp.division_id = $1
           AND u.is_active = TRUE
           AND ($2::int IS NULL OR sp.teaching_group_id = $2)
           AND ${sqlBatchMatches('sp.admission_batch', '$4::text')}
           AND NOT EXISTS (
             SELECT 1 FROM attendance_session_scans ass
             WHERE ass.session_id = $3 AND ass.student_profile_id = sp.id
           )`,
        [session.division_id, session.teaching_group_id, sessionId, session.subject_admission_batch || null]
      );

      const dateStr = formatLocalDate(session.session_date);

      for (const s of missingRes.rows) {
        await client.query(
          `INSERT INTO attendance_session_scans
             (session_id, student_profile_id, status, marked_via, marked_by)
           VALUES ($1, $2, 'A', 'MANUAL', $3)
           ON CONFLICT (session_id, student_profile_id) DO NOTHING`,
          [sessionId, s.student_profile_id, scope.actorUserId]
        );
        await client.query(
          `INSERT INTO attendance_records
             (student_profile_id, subject_id, attendance_date, status, marked_by)
           VALUES ($1, $2, $3, 'A', $4)
           ON CONFLICT (student_profile_id, subject_id, attendance_date) DO UPDATE
             SET status = EXCLUDED.status, marked_by = EXCLUDED.marked_by`,
          [s.student_profile_id, session.subject_id, dateStr, scope.actorUserId]
        );
        await notifyAttendanceAlertIfNeeded(client, {
          actorUserId: scope.actorUserId,
          departmentId: session.department_id,
          sessionId,
          subjectId: session.subject_id,
          studentProfileId: s.student_profile_id,
          status: 'A',
          sessionDate: dateStr,
        });
        autoAbsentCount += 1;
      }
    }

    await recordAudit(client, {
      actorUserId: scope.actorUserId,
      actorRole: scope.actorRole,
      action: 'ATTENDANCE_SESSION_CLOSED',
      entityType: 'attendance_session',
      entityId: sessionId,
      details: {
        departmentId: session.department_id,
        markUnscannedAbsent: Boolean(markUnscannedAbsent),
        autoAbsentCount,
      },
      ipAddress,
    });
  });

  return getSessionDetailForScope(scope, sessionId);
}

async function saveManualAttendanceForScope(scope, sessionId, records, ipAddress = null) {
  if (!Array.isArray(records) || records.length === 0) {
    throw new AppError(400, 'EMPTY_RECORDS', 'Provide at least one student attendance entry.');
  }

  for (const item of records) {
    const id = Number(item?.studentProfileId);
    const status = String(item?.status || '').toUpperCase();
    if (!Number.isInteger(id) || id <= 0 || !VALID_STATUSES.has(status)) {
      throw new AppError(400, 'INVALID_RECORD', 'Each record must have a valid studentProfileId and status (P, A, or NA).');
    }
  }

  const scopeFilter = scope.ownerOnly ? 'ats.faculty_user_id = $2' : 'ats.department_id = $2';
  const scopeParam = scope.ownerOnly ? scope.actorUserId : scope.departmentId;

  await db.withTransaction(async (client) => {
    const sessionRes = await client.query(
      `SELECT ats.*, s.admission_batch AS subject_admission_batch
       FROM attendance_sessions ats
       JOIN subjects s ON s.id = ats.subject_id
       WHERE ats.id = $1 AND ${scopeFilter}
       FOR UPDATE OF ats`,
      [sessionId, scopeParam]
    );
    if (sessionRes.rowCount === 0) {
      throw new AppError(404, 'SESSION_NOT_FOUND', 'Attendance session not found.');
    }
    const session = sessionRes.rows[0];
    const dateStr = formatLocalDate(session.session_date);

    const eligibleRes = await client.query(
      `SELECT sp.id
       FROM student_profiles sp
       JOIN users u ON u.id = sp.user_id
       WHERE sp.division_id = $1
         AND u.is_active = TRUE
         AND ($2::int IS NULL OR sp.teaching_group_id = $2)
         AND ${sqlBatchMatches('sp.admission_batch', '$3::text')}`,
      [session.division_id, session.teaching_group_id, session.subject_admission_batch || null]
    );
    const eligibleIds = new Set(eligibleRes.rows.map((r) => r.id));

    const qrLockedRes = await client.query(
      `SELECT student_profile_id
       FROM attendance_session_scans
       WHERE session_id = $1 AND marked_via = 'QR' AND status = 'P'`,
      [sessionId]
    );
    const qrLockedIds = new Set(qrLockedRes.rows.map((r) => r.student_profile_id));

    for (const item of records) {
      const studentProfileId = Number(item.studentProfileId);
      const status = String(item.status).toUpperCase();
      if (!eligibleIds.has(studentProfileId)) {
        throw new AppError(400, 'STUDENT_NOT_IN_CLASS', `Student ${studentProfileId} is not enrolled in this class.`);
      }
      if (qrLockedIds.has(studentProfileId)) {
        // QR-verified Present attendance cannot be manually altered or unmarked.
        continue;
      }

      await client.query(
        `INSERT INTO attendance_session_scans
           (session_id, student_profile_id, status, marked_via, marked_by, scanned_at)
         VALUES ($1, $2, $3, 'MANUAL', $4, NOW())
         ON CONFLICT (session_id, student_profile_id) DO UPDATE
           SET status = EXCLUDED.status,
               marked_via = 'MANUAL',
               marked_by = EXCLUDED.marked_by,
               scanned_at = NOW()`,
        [sessionId, studentProfileId, status, scope.actorUserId]
      );

      await client.query(
        `INSERT INTO attendance_records
           (student_profile_id, subject_id, attendance_date, status, marked_by)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (student_profile_id, subject_id, attendance_date) DO UPDATE
           SET status = EXCLUDED.status, marked_by = EXCLUDED.marked_by`,
        [studentProfileId, session.subject_id, dateStr, status, scope.actorUserId]
      );
      await notifyAttendanceAlertIfNeeded(client, {
        actorUserId: scope.actorUserId,
        departmentId: session.department_id,
        sessionId,
        subjectId: session.subject_id,
        studentProfileId,
        status,
        sessionDate: dateStr,
      });
    }

    await recordAudit(client, {
      actorUserId: scope.actorUserId,
      actorRole: scope.actorRole,
      action: 'ATTENDANCE_MANUAL_SAVED',
      entityType: 'attendance_session',
      entityId: sessionId,
      details: { departmentId: session.department_id, count: records.length, date: dateStr },
      ipAddress,
    });
  });

  return getSessionDetailForScope(scope, sessionId);
}

async function startSession(hodUserId, body, ipAddress = null) {
  const mode = String(body?.mode || 'MANUAL').toUpperCase();
  if (mode === 'QR') {
    throw new AppError(
      403,
      'HOD_QR_DISABLED',
      'Live QR attendance is launched by Faculty. HOD uses Attendance Monitor for oversight and manual overrides.'
    );
  }
  const scope = await resolveHodScope(hodUserId);
  return startSessionForScope(scope, { ...body, mode: 'MANUAL' }, ipAddress);
}

async function getSessionDetail(hodUserId, sessionId) {
  const scope = await resolveHodScope(hodUserId);
  return getSessionDetailForScope(scope, sessionId);
}

async function closeSession(hodUserId, sessionId, options, ipAddress = null) {
  const scope = await resolveHodScope(hodUserId);
  return closeSessionForScope(scope, sessionId, options, ipAddress);
}

async function saveManualAttendance(hodUserId, sessionId, records, ipAddress = null) {
  const scope = await resolveHodScope(hodUserId);
  return saveManualAttendanceForScope(scope, sessionId, records, ipAddress);
}

async function startFacultySession(facultyUserId, body, ipAddress = null) {
  const scope = await resolveFacultyScope(facultyUserId);
  return startSessionForScope(scope, body, ipAddress);
}

async function getFacultySessionDetail(facultyUserId, sessionId) {
  const scope = await resolveFacultyScope(facultyUserId);
  return getSessionDetailForScope(scope, sessionId);
}

async function closeFacultySession(facultyUserId, sessionId, options, ipAddress = null) {
  const scope = await resolveFacultyScope(facultyUserId);
  return closeSessionForScope(scope, sessionId, options, ipAddress);
}

async function saveFacultyManualAttendance(facultyUserId, sessionId, records, ipAddress = null) {
  const scope = await resolveFacultyScope(facultyUserId);
  return saveManualAttendanceForScope(scope, sessionId, records, ipAddress);
}

async function submitStudentQrScan(studentUserId, body, ipAddress = null) {
  const { sessionId } = parseQrToken(body.token);
  const deviceHash = hashDeviceId(body.deviceId, sessionId);

  const studentRes = await db.query(
    `SELECT sp.id, sp.division_id, sp.teaching_group_id, sp.roll_number, sp.admission_batch
     FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     WHERE sp.user_id = $1 AND u.is_active = TRUE`,
    [studentUserId]
  );
  if (studentRes.rowCount === 0) {
    throw new AppError(404, 'STUDENT_PROFILE_NOT_FOUND', 'Student profile not found.');
  }
  const student = studentRes.rows[0];

  const sessionRes = await db.query(
    `SELECT ats.*, s.code AS subject_code, s.name AS subject_name, s.admission_batch AS subject_admission_batch
     FROM attendance_sessions ats
     JOIN subjects s ON s.id = ats.subject_id
     WHERE ats.id = $1`,
    [sessionId]
  );
  if (sessionRes.rowCount === 0) {
    throw new AppError(404, 'SESSION_NOT_FOUND', 'QR attendance session does not exist.');
  }
  const session = sessionRes.rows[0];

  if (session.mode !== 'QR' || session.status !== 'ACTIVE') {
    throw new AppError(400, 'SESSION_CLOSED', 'This attendance session is already closed.');
  }
  if (session.expires_at && new Date(session.expires_at).getTime() <= Date.now()) {
    await db.query(`UPDATE attendance_sessions SET status = 'CLOSED', closed_at = NOW() WHERE id = $1`, [session.id]);
    throw new AppError(400, 'SESSION_CLOSED', 'This attendance session has expired.');
  }

  if (student.division_id !== session.division_id) {
    throw new AppError(403, 'NOT_ENROLLED_IN_CLASS', 'You are not enrolled in this division.');
  }
  if (session.teaching_group_id && student.teaching_group_id !== session.teaching_group_id) {
    throw new AppError(403, 'NOT_ENROLLED_IN_CLASS', 'You are not assigned to this lab/elective batch.');
  }
  if (!matchesBatch(student.admission_batch, session.subject_admission_batch)) {
    throw new AppError(403, 'NOT_ENROLLED_IN_CLASS', 'Your admission batch does not match this subject.');
  }

  const validToken = verifyQrToken(
    body.token,
    session.id,
    session.qr_secret,
    session.qr_rotation_seconds
  );
  if (!validToken) {
    throw new AppError(
      400,
      'QR_EXPIRED',
      'QR code expired or invalid. Scan the live QR currently shown in class.'
    );
  }

  let studentLat = null;
  let studentLng = null;
  let accuracyMeters = null;
  let distanceMeters = null;

  if (body.latitude !== undefined && body.latitude !== null && body.latitude !== '') {
    studentLat = parseCoordinate(body.latitude, -90, 90, 'Your latitude');
  }
  if (body.longitude !== undefined && body.longitude !== null && body.longitude !== '') {
    studentLng = parseCoordinate(body.longitude, -180, 180, 'Your longitude');
  }
  if (body.accuracy !== undefined && body.accuracy !== null && body.accuracy !== '') {
    const acc = Number(body.accuracy);
    if (Number.isFinite(acc) && acc >= 0) {
      accuracyMeters = Math.round(acc * 100) / 100;
    }
  }

  if (session.require_location) {
    if (studentLat === null || studentLng === null) {
      throw new AppError(
        400,
        'LOCATION_REQUIRED',
        'Location permission is required to verify you are inside the classroom radius.'
      );
    }
    if (accuracyMeters !== null && accuracyMeters > 1500) {
      throw new AppError(
        400,
        'LOW_GPS_ACCURACY',
        `GPS accuracy (${Math.round(accuracyMeters)}m) is too imprecise. Turn on high-accuracy mobile GPS and retry.`
      );
    }

    const centerLat = Number(session.center_lat);
    const centerLng = Number(session.center_lng);
    const radius = Number(session.radius_meters || 150);
    distanceMeters = haversineDistanceMeters(studentLat, studentLng, centerLat, centerLng);

    if (distanceMeters > radius) {
      throw new AppError(
        403,
        'OUTSIDE_RADIUS',
        `You are ${Math.round(distanceMeters)}m from the classroom (allowed limit: ${radius}m).`
      );
    }
  } else if (studentLat !== null && studentLng !== null && session.center_lat && session.center_lng) {
    distanceMeters = haversineDistanceMeters(
      studentLat,
      studentLng,
      Number(session.center_lat),
      Number(session.center_lng)
    );
  }

  const dateStr = formatLocalDate(session.session_date);

  return db.withTransaction(async (client) => {
    const existingSelf = await client.query(
      `SELECT id, status, distance_meters, scanned_at
       FROM attendance_session_scans
       WHERE session_id = $1 AND student_profile_id = $2`,
      [session.id, student.id]
    );
    if (existingSelf.rowCount > 0 && existingSelf.rows[0].status === 'P') {
      return {
        alreadyMarked: true,
        status: 'P',
        subjectCode: session.subject_code,
        subjectName: session.subject_name,
        sessionDate: dateStr,
        distanceMeters:
          existingSelf.rows[0].distance_meters !== null
            ? Number(existingSelf.rows[0].distance_meters)
            : distanceMeters,
      };
    }

    const deviceUsed = await client.query(
      `SELECT student_profile_id
       FROM attendance_session_scans
       WHERE session_id = $1 AND device_hash = $2 AND marked_via = 'QR' AND student_profile_id <> $3`,
      [session.id, deviceHash, student.id]
    );
    if (deviceUsed.rowCount > 0) {
      throw new AppError(
        409,
        'DEVICE_ALREADY_USED',
        'This device was already used to mark another student present in this session.'
      );
    }

    await client.query(
      `INSERT INTO attendance_session_scans
         (session_id, student_profile_id, status, marked_via, student_lat, student_lng,
          gps_accuracy_meters, distance_meters, device_hash, marked_by, scanned_at)
       VALUES ($1, $2, 'P', 'QR', $3, $4, $5, $6, $7, $8, NOW())
       ON CONFLICT (session_id, student_profile_id) DO UPDATE
         SET status = 'P',
             marked_via = 'QR',
             student_lat = EXCLUDED.student_lat,
             student_lng = EXCLUDED.student_lng,
             gps_accuracy_meters = EXCLUDED.gps_accuracy_meters,
             distance_meters = EXCLUDED.distance_meters,
             device_hash = EXCLUDED.device_hash,
             marked_by = EXCLUDED.marked_by,
             scanned_at = NOW()`,
      [session.id, student.id, studentLat, studentLng, accuracyMeters, distanceMeters, deviceHash, studentUserId]
    );

    await client.query(
      `INSERT INTO attendance_records
         (student_profile_id, subject_id, attendance_date, status, marked_by)
       VALUES ($1, $2, $3, 'P', $4)
       ON CONFLICT (student_profile_id, subject_id, attendance_date) DO UPDATE
         SET status = 'P', marked_by = EXCLUDED.marked_by`,
      [student.id, session.subject_id, dateStr, session.faculty_user_id]
    );

    await recordAudit(client, {
      actorUserId: studentUserId,
      actorRole: 'STUDENT',
      action: 'ATTENDANCE_QR_SCANNED',
      entityType: 'attendance_session',
      entityId: session.id,
      details: {
        studentProfileId: student.id,
        subjectCode: session.subject_code,
        distanceMeters,
        requireLocation: Boolean(session.require_location),
      },
      ipAddress,
    });

    return {
      alreadyMarked: false,
      status: 'P',
      subjectCode: session.subject_code,
      subjectName: session.subject_name,
      sessionDate: dateStr,
      distanceMeters,
    };
  });
}

module.exports = {
  formatLocalDate,
  haversineDistanceMeters,
  parseCoordinate,
  buildQrToken,
  parseQrToken,
  verifyQrToken,
  hashDeviceId,
  getAttendanceOverview,
  getFacultyAttendanceWorkspace,
  updateDepartmentGeofence,
  startSession,
  getSessionDetail,
  closeSession,
  saveManualAttendance,
  startFacultySession,
  getFacultySessionDetail,
  closeFacultySession,
  saveFacultyManualAttendance,
  submitStudentQrScan,
};
