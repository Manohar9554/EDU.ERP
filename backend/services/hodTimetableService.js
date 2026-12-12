const db = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { recordAudit } = require('../utils/audit');
const { matchesBatch } = require('../utils/batchScope');
const { resolveDepartmentId } = require('./hodFacultyService');
const hodAssignmentService = require('./hodAssignmentService');

const DAY_NAMES = {
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
};

const VALID_SLOT_TYPES = new Set(['LECTURE', 'LAB', 'TUTORIAL']);

function normalizeTime(value, label = 'Time') {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) {
    throw new AppError(400, 'INVALID_TIME', `${label} must be in HH:MM format.`);
  }
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    throw new AppError(400, 'INVALID_TIME', `${label} is out of range.`);
  }
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function timeToMinutes(hhmm) {
  const clean = String(hhmm || '').slice(0, 5);
  const [h, m] = clean.split(':').map(Number);
  return h * 60 + m;
}

/** Checks faculty, room, and division/batch overlap clashes against existing slots. */
function findTimeClashes(existingSlots, candidate, excludeId = null) {
  const clashes = [];
  const candStart = timeToMinutes(candidate.startTime);
  const candEnd = timeToMinutes(candidate.endTime);
  const candRoom = String(candidate.roomCode || '').trim().toUpperCase();
  const candDay = Number(candidate.dayOfWeek);
  const candGroup = candidate.teachingGroupId ? Number(candidate.teachingGroupId) : null;

  for (const slot of existingSlots) {
    if (excludeId && Number(slot.id) === Number(excludeId)) continue;
    if (Number(slot.dayOfWeek) !== candDay) continue;
    if (
      candidate.academicYearId &&
      slot.academicYearId &&
      Number(candidate.academicYearId) !== Number(slot.academicYearId)
    ) {
      continue;
    }

    const slotStart = timeToMinutes(slot.startTime);
    const slotEnd = timeToMinutes(slot.endTime);
    const overlaps = slotStart < candEnd && candStart < slotEnd;
    if (!overlaps) continue;

    const timeRange = `${slot.startTime}–${slot.endTime}`;
    const dayLabel = DAY_NAMES[candDay] || `Day ${candDay}`;

    if (Number(slot.facultyId) === Number(candidate.facultyId)) {
      clashes.push({
        type: 'FACULTY_CLASH',
        slotId: slot.id,
        message: `Faculty clash on ${dayLabel} (${timeRange}): ${slot.facultyName || 'Faculty'} already teaches ${slot.subjectCode} (${slot.divisionName}).`,
      });
    }

    if (candRoom && String(slot.roomCode || '').trim().toUpperCase() === candRoom) {
      clashes.push({
        type: 'ROOM_CLASH',
        slotId: slot.id,
        message: `Room clash on ${dayLabel} (${timeRange}): Room ${candRoom} is already booked for ${slot.subjectCode} (${slot.divisionName}).`,
      });
    }

    if (Number(slot.divisionId) === Number(candidate.divisionId)) {
      const slotGroup = slot.teachingGroupId ? Number(slot.teachingGroupId) : null;
      const distinctSubgroups = candGroup !== null && slotGroup !== null && candGroup !== slotGroup;
      if (!distinctSubgroups) {
        clashes.push({
          type: 'DIVISION_CLASH',
          slotId: slot.id,
          message: `Class clash on ${dayLabel} (${timeRange}): Division ${slot.divisionName} already has ${slot.subjectCode}.`,
        });
      }
    }
  }

  return clashes;
}

function formatTimetableSlot(row) {
  return {
    id: row.id,
    departmentId: row.department_id,
    academicYearId: row.academic_year_id,
    academicYearLabel: row.academic_year_label || null,
    allocationId: row.allocation_id,
    programId: row.program_id,
    programCode: row.program_code,
    programName: row.program_name,
    semester: row.semester,
    divisionId: row.division_id,
    divisionName: row.division_name,
    teachingGroupId: row.teaching_group_id,
    teachingGroupCode: row.teaching_group_code || null,
    subjectId: row.subject_id,
    subjectCode: row.subject_code,
    subjectName: row.subject_name,
    facultyId: row.faculty_id,
    facultyName: row.faculty_name,
    facultyCode: row.faculty_code || null,
    dayOfWeek: Number(row.day_of_week),
    dayName: DAY_NAMES[Number(row.day_of_week)] || `Day ${row.day_of_week}`,
    startTime: String(row.start_time).slice(0, 5),
    endTime: String(row.end_time).slice(0, 5),
    roomCode: row.room_code,
    slotType: row.slot_type,
    status: row.status,
    publishedAt: row.published_at,
    updatedAt: row.updated_at,
  };
}

async function fetchDepartmentSlots(dbClient, departmentId, filters = {}) {
  const params = [departmentId];
  const where = ['ts.department_id = $1'];

  if (filters.programId) {
    params.push(filters.programId);
    where.push(`ts.program_id = $${params.length}`);
  }
  if (filters.semester) {
    params.push(filters.semester);
    where.push(`ts.semester = $${params.length}`);
  }
  if (filters.divisionId) {
    params.push(filters.divisionId);
    where.push(`ts.division_id = $${params.length}`);
  }
  if (filters.facultyId) {
    params.push(filters.facultyId);
    where.push(`ts.faculty_id = $${params.length}`);
  }

  const res = await dbClient.query(
    `SELECT ts.*,
            ay.label AS academic_year_label,
            p.code AS program_code, p.name AS program_name,
            d.name AS division_name,
            tg.code AS teaching_group_code,
            s.code AS subject_code, s.name AS subject_name,
            u.name AS faculty_name, fp.short_code AS faculty_code
     FROM timetable_slots ts
     JOIN programs p ON p.id = ts.program_id
     JOIN divisions d ON d.id = ts.division_id
     JOIN subjects s ON s.id = ts.subject_id
     JOIN users u ON u.id = ts.faculty_id
     LEFT JOIN faculty_profiles fp ON fp.user_id = u.id
     LEFT JOIN teaching_groups tg ON tg.id = ts.teaching_group_id
     LEFT JOIN academic_years ay ON ay.id = ts.academic_year_id
     WHERE ${where.join(' AND ')}
     ORDER BY ts.day_of_week ASC, ts.start_time ASC, d.name ASC`,
    params
  );

  return res.rows.map(formatTimetableSlot);
}

async function getTimetableWorkspace(hodUserId, filters = {}) {
  const departmentId = await resolveDepartmentId(hodUserId);

  const [slots, allSlots, meta, allocPayload, deptRes] = await Promise.all([
    fetchDepartmentSlots(db, departmentId, filters),
    fetchDepartmentSlots(db, departmentId, {}),
    hodAssignmentService.getMeta(hodUserId),
    hodAssignmentService.listAllocations(hodUserId, {}),
    db.query('SELECT timetable_dirty FROM departments WHERE id = $1', [departmentId]),
  ]);

  const draftCount = allSlots.filter((s) => s.status === 'DRAFT').length;
  const dirtyFlag = Boolean(deptRes.rows[0]?.timetable_dirty);

  return {
    slots,
    allSlots,
    meta,
    allocations: allocPayload?.allocations || [],
    draftCount,
    unpublishedChanges: dirtyFlag || draftCount > 0,
  };
}

async function validateAndResolveSlotInput(client, departmentId, body) {
  const academicYearId = body.academicYearId ? Number(body.academicYearId) : null;
  const allocationId = body.allocationId ? Number(body.allocationId) : null;
  const subjectId = Number(body.subjectId);
  const divisionId = Number(body.divisionId);
  const teachingGroupId = body.teachingGroupId ? Number(body.teachingGroupId) : null;
  const facultyId = Number(body.facultyId);
  const dayOfWeek = Number(body.dayOfWeek);
  const startTime = normalizeTime(body.startTime, 'Start time');
  const endTime = normalizeTime(body.endTime, 'End time');
  const roomCode = String(body.roomCode || '').trim().toUpperCase().slice(0, 24);
  const slotType = String(body.slotType || 'LECTURE').toUpperCase();

  if (!Number.isInteger(subjectId) || subjectId <= 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Subject is required.');
  }
  if (!Number.isInteger(divisionId) || divisionId <= 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Division is required.');
  }
  if (!Number.isInteger(facultyId) || facultyId <= 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Faculty member is required.');
  }
  if (!Number.isInteger(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > 6) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Day must be Monday (1) through Saturday (6).');
  }
  if (timeToMinutes(endTime) <= timeToMinutes(startTime)) {
    throw new AppError(400, 'INVALID_TIME_RANGE', 'End time must be after start time.');
  }
  if (!roomCode) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Room code is required (e.g., L7, C2).');
  }
  if (!VALID_SLOT_TYPES.has(slotType)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Slot type must be LECTURE, LAB, or TUTORIAL.');
  }

  const [subjRes, divRes, facRes] = await Promise.all([
    client.query(
      'SELECT id, code, program_id, semester, department_id, admission_batch FROM subjects WHERE id = $1 AND department_id = $2',
      [subjectId, departmentId]
    ),
    client.query(
      `SELECT d.id, d.program_id, d.semester, d.admission_batch, p.department_id
       FROM divisions d
       JOIN programs p ON p.id = d.program_id
       WHERE d.id = $1 AND p.department_id = $2`,
      [divisionId, departmentId]
    ),
    client.query(
      `SELECT fp.user_id
       FROM faculty_profiles fp
       JOIN users u ON u.id = fp.user_id
       WHERE fp.user_id = $1 AND fp.department_id = $2 AND u.is_active = TRUE`,
      [facultyId, departmentId]
    ),
  ]);

  if (subjRes.rowCount === 0) {
    throw new AppError(404, 'SUBJECT_NOT_FOUND', 'Subject not found in your department.');
  }
  if (divRes.rowCount === 0) {
    throw new AppError(404, 'DIVISION_NOT_FOUND', 'Division not found in your department.');
  }
  if (facRes.rowCount === 0) {
    throw new AppError(404, 'FACULTY_NOT_FOUND', 'Active faculty member not found in your department.');
  }

  const subj = subjRes.rows[0];
  const div = divRes.rows[0];
  if (subj.program_id !== div.program_id || subj.semester !== div.semester) {
    throw new AppError(
      400,
      'PROGRAM_MISMATCH',
      'Selected subject and division must belong to the same program and semester.'
    );
  }
  if (!matchesBatch(div.admission_batch, subj.admission_batch)) {
    throw new AppError(
      400,
      'PROGRAM_MISMATCH',
      `Selected subject (${subj.admission_batch || 'unassigned'}) does not match division batch (${div.admission_batch}).`
    );
  }

  if (teachingGroupId) {
    const tgRes = await client.query(
      'SELECT id FROM teaching_groups WHERE id = $1 AND division_id = $2',
      [teachingGroupId, divisionId]
    );
    if (tgRes.rowCount === 0) {
      throw new AppError(400, 'GROUP_NOT_FOUND', 'Teaching group does not belong to the chosen division.');
    }
  }

  return {
    academicYearId,
    allocationId,
    programId: div.program_id,
    semester: div.semester,
    divisionId,
    teachingGroupId,
    subjectId,
    facultyId,
    dayOfWeek,
    startTime,
    endTime,
    roomCode,
    slotType,
  };
}

async function createSlot(hodUserId, body, ipAddress = null) {
  const departmentId = await resolveDepartmentId(hodUserId);

  const createdId = await db.withTransaction(async (client) => {
    const input = await validateAndResolveSlotInput(client, departmentId, body);
    const existingSlots = await fetchDepartmentSlots(client, departmentId, {});
    const clashes = findTimeClashes(existingSlots, input, null);
    if (clashes.length > 0) {
      throw new AppError(409, clashes[0].type, clashes[0].message, { clashes });
    }

    const res = await client.query(
      `INSERT INTO timetable_slots
         (department_id, academic_year_id, allocation_id, program_id, semester, division_id,
          teaching_group_id, subject_id, faculty_id, day_of_week, start_time, end_time,
          room_code, slot_type, status, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'DRAFT', $15)
       RETURNING id`,
      [
        departmentId,
        input.academicYearId,
        input.allocationId,
        input.programId,
        input.semester,
        input.divisionId,
        input.teachingGroupId,
        input.subjectId,
        input.facultyId,
        input.dayOfWeek,
        input.startTime,
        input.endTime,
        input.roomCode,
        input.slotType,
        hodUserId,
      ]
    );

    await client.query('UPDATE departments SET timetable_dirty = TRUE WHERE id = $1', [departmentId]);
    const slotId = res.rows[0].id;
    await recordAudit(client, {
      actorUserId: hodUserId,
      actorRole: 'HOD',
      action: 'TIMETABLE_SLOT_CREATED',
      entityType: 'timetable_slot',
      entityId: slotId,
      details: { departmentId, ...input },
      ipAddress,
    });
    return slotId;
  });

  const rows = await fetchDepartmentSlots(db, departmentId, {});
  return { slot: rows.find((r) => r.id === createdId) };
}

async function updateSlot(hodUserId, slotId, body, ipAddress = null) {
  const departmentId = await resolveDepartmentId(hodUserId);

  await db.withTransaction(async (client) => {
    const existingRes = await client.query(
      'SELECT id FROM timetable_slots WHERE id = $1 AND department_id = $2 FOR UPDATE',
      [slotId, departmentId]
    );
    if (existingRes.rowCount === 0) {
      throw new AppError(404, 'SLOT_NOT_FOUND', 'Timetable slot not found in your department.');
    }

    const input = await validateAndResolveSlotInput(client, departmentId, body);
    const existingSlots = await fetchDepartmentSlots(client, departmentId, {});
    const clashes = findTimeClashes(existingSlots, input, slotId);
    if (clashes.length > 0) {
      throw new AppError(409, clashes[0].type, clashes[0].message, { clashes });
    }

    await client.query(
      `UPDATE timetable_slots
       SET academic_year_id = $2,
           allocation_id = $3,
           program_id = $4,
           semester = $5,
           division_id = $6,
           teaching_group_id = $7,
           subject_id = $8,
           faculty_id = $9,
           day_of_week = $10,
           start_time = $11,
           end_time = $12,
           room_code = $13,
           slot_type = $14,
           status = 'DRAFT',
           updated_at = NOW()
       WHERE id = $1`,
      [
        slotId,
        input.academicYearId,
        input.allocationId,
        input.programId,
        input.semester,
        input.divisionId,
        input.teachingGroupId,
        input.subjectId,
        input.facultyId,
        input.dayOfWeek,
        input.startTime,
        input.endTime,
        input.roomCode,
        input.slotType,
      ]
    );

    await client.query('UPDATE departments SET timetable_dirty = TRUE WHERE id = $1', [departmentId]);
    await recordAudit(client, {
      actorUserId: hodUserId,
      actorRole: 'HOD',
      action: 'TIMETABLE_SLOT_UPDATED',
      entityType: 'timetable_slot',
      entityId: slotId,
      details: { departmentId, ...input },
      ipAddress,
    });
  });

  const rows = await fetchDepartmentSlots(db, departmentId, {});
  return { slot: rows.find((r) => r.id === slotId) };
}

async function deleteSlot(hodUserId, slotId, ipAddress = null) {
  const departmentId = await resolveDepartmentId(hodUserId);

  return db.withTransaction(async (client) => {
    const res = await client.query(
      `DELETE FROM timetable_slots
       WHERE id = $1 AND department_id = $2
       RETURNING id, subject_id, division_id, day_of_week, start_time, end_time, room_code`,
      [slotId, departmentId]
    );
    if (res.rowCount === 0) {
      throw new AppError(404, 'SLOT_NOT_FOUND', 'Timetable slot not found in your department.');
    }

    await client.query('UPDATE departments SET timetable_dirty = TRUE WHERE id = $1', [departmentId]);
    await recordAudit(client, {
      actorUserId: hodUserId,
      actorRole: 'HOD',
      action: 'TIMETABLE_SLOT_DELETED',
      entityType: 'timetable_slot',
      entityId: slotId,
      details: { departmentId, deleted: res.rows[0] },
      ipAddress,
    });
    return { deletedId: slotId };
  });
}

async function publishTimetable(hodUserId, ipAddress = null) {
  const departmentId = await resolveDepartmentId(hodUserId);

  return db.withTransaction(async (client) => {
    const pubRes = await client.query(
      `UPDATE timetable_slots
       SET status = 'PUBLISHED', published_at = NOW(), published_by = $2, updated_at = NOW()
       WHERE department_id = $1 AND status = 'DRAFT'`,
      [departmentId, hodUserId]
    );
    await client.query('UPDATE departments SET timetable_dirty = FALSE WHERE id = $1', [departmentId]);

    await recordAudit(client, {
      actorUserId: hodUserId,
      actorRole: 'HOD',
      action: 'TIMETABLE_PUBLISHED',
      entityType: 'department',
      entityId: departmentId,
      details: { departmentId, publishedSlotsCount: pubRes.rowCount },
      ipAddress,
    });

    return { publishedCount: pubRes.rowCount };
  });
}

module.exports = {
  DAY_NAMES,
  normalizeTime,
  timeToMinutes,
  findTimeClashes,
  formatTimetableSlot,
  getTimetableWorkspace,
  createSlot,
  updateSlot,
  deleteSlot,
  publishTimetable,
};
