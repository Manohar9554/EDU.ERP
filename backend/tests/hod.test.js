const assert = require('node:assert/strict');
const test = require('node:test');
const { DEFAULTER_THRESHOLD, attendancePercent, buildAttentionItems, formatActivityRows } = require('../services/hodService');
const { formatFacultyRow } = require('../services/hodFacultyService');
const { computeWorkloadProjection, formatAllocationRow } = require('../services/hodAssignmentService');
const {
  formatLocalDate,
  haversineDistanceMeters,
  buildQrToken,
  verifyQrToken,
  parseCoordinate,
  hashDeviceId,
} = require('../services/attendanceSessionService');
const { findTimeClashes, normalizeTime } = require('../services/hodTimetableService');

test('attendancePercent returns one decimal and handles empty totals', () => {
  assert.equal(attendancePercent(4, 5), 80);
  assert.equal(attendancePercent(2, 3), 66.7);
  assert.equal(attendancePercent(0, 0), 0);
});

test('buildAttentionItems marks defaulters and unallocated faculty', () => {
  const items = buildAttentionItems({
    defaulters: [{ id: 7, name: 'Aarav Sharma', roll_number: '25032211001', present: 3, total: 5 }],
    facultyWithoutAllocation: [{ id: 9, name: 'Swati V Patel', short_code: 'SVP' }],
  });

  assert.equal(items.length, 2);
  assert.equal(items[0].id, 'student-7');
  assert.match(items[0].detail, /60% across 5/);
  assert.equal(items[1].id, 'faculty-9');
});

test('formatActivityRows normalizes audit rows', () => {
  const rows = formatActivityRows([
    {
      id: 1,
      action: 'ALLOCATION_CREATED',
      entity_type: 'class_allocations',
      entity_id: '3',
      actor_name: 'Savan K Patel',
      actor_role: 'HOD',
      details: { departmentId: 1 },
      created_at: '2026-12-11T00:00:00.000Z',
    },
  ]);

  assert.equal(rows[0].actor, 'Savan K Patel');
  assert.equal(rows[0].entityType, 'class_allocations');
  assert.equal(rows[0].details.departmentId, 1);
});

test('formatFacultyRow maps database profile fields for the HOD UI', () => {
  const row = formatFacultyRow({
    id: 4,
    name: 'Swati V Patel',
    email: 'svp@mpics.edu.in',
    is_active: true,
    short_code: 'SVP',
    designation: 'Associate Professor',
    max_weekly_hours: 18,
    phone: '9999999999',
    allocated_hours: '12',
    allocation_count: '3',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
    last_login_at: null,
  });

  assert.equal(row.shortCode, 'SVP');
  assert.equal(row.maxWeeklyHours, 18);
  assert.equal(row.allocatedHours, 12);
  assert.equal(row.allocationCount, 3);
  assert.equal(row.isActive, true);
});

test('defaulter threshold is 75 percent', () => {
  assert.equal(DEFAULTER_THRESHOLD, 0.75);
});

test('computeWorkloadProjection detects overload and subtracts previous assignment on edit', () => {
  const safeProj = computeWorkloadProjection(12, 4, 18, 0);
  assert.equal(safeProj.currentHours, 12);
  assert.equal(safeProj.projectedHours, 16);
  assert.equal(safeProj.overload, false);

  const overloadProj = computeWorkloadProjection(16, 4, 18, 0);
  assert.equal(overloadProj.projectedHours, 20);
  assert.equal(overloadProj.overload, true);

  const editSameFaculty = computeWorkloadProjection(16, 6, 18, 4);
  assert.equal(editSameFaculty.currentHours, 12);
  assert.equal(editSameFaculty.projectedHours, 18);
  assert.equal(editSameFaculty.overload, false);
});

test('formatAllocationRow maps class allocation payload cleanly', () => {
  const row = formatAllocationRow({
    id: 12,
    academic_year_id: 2,
    academic_year_label: '2026-27',
    faculty_id: 5,
    faculty_name: 'Savan K Patel',
    faculty_code: 'SKP',
    faculty_max_hours: 18,
    faculty_allocated_hours: '20',
    subject_id: 3,
    subject_code: 'U33A3DBM',
    subject_name: 'Database Management System',
    division_id: 4,
    division_name: 'III-A',
    semester: 3,
    program_id: 1,
    program_code: 'BCA',
    program_name: 'BCA',
    teaching_group_id: 7,
    teaching_group_code: 'B1',
    teaching_group_type: 'LAB_BATCH',
    room_code: 'L7',
    weekly_hours: '4',
    created_at: '2026-12-11T00:00:00.000Z',
  });

  assert.equal(row.id, 12);
  assert.equal(row.facultyCode, 'SKP');
  assert.equal(row.facultyAllocatedHours, 20);
  assert.equal(row.overload, true);
  assert.equal(row.teachingGroupCode, 'B1');
  assert.equal(row.weeklyHours, 4);
});

test('haversineDistanceMeters measures classroom distance accurately', () => {
  const sameSpot = haversineDistanceMeters(23.5295, 72.4572, 23.5295, 72.4572);
  assert.equal(sameSpot, 0);

  // ~111m apart per 0.001 degree of latitude
  const nearby = haversineDistanceMeters(23.5295, 72.4572, 23.5305, 72.4572);
  assert.ok(nearby > 100 && nearby < 120, `expected ~111m, got ${nearby}`);

  const remote = haversineDistanceMeters(23.5295, 72.4572, 23.0225, 72.5714);
  assert.ok(remote > 50000, `expected >50km, got ${remote}`);
});

test('rotating QR token verifies within window and rejects expired or tampered tokens', () => {
  const secret = 'test-qr-secret-key';
  const now = 1765450000000;
  const generated = buildQrToken(42, secret, 15, now);

  assert.ok(generated.token.startsWith('EDUQR1.42.'));
  assert.equal(verifyQrToken(generated.token, 42, secret, 15, now + 5000), true);
  assert.equal(verifyQrToken(generated.token, 42, secret, 15, now + 15000), true);
  assert.equal(verifyQrToken(generated.token, 42, secret, 15, now + 40000), false);
  assert.equal(verifyQrToken(`${generated.token}x`, 42, secret, 15, now), false);
  assert.equal(verifyQrToken(generated.token, 99, secret, 15, now), false);
});

test('parseCoordinate and hashDeviceId validate inputs safely', () => {
  assert.equal(parseCoordinate('23.5295123', -90, 90, 'Latitude'), 23.529512);
  assert.throws(() => parseCoordinate('120', -90, 90, 'Latitude'));
  assert.equal(hashDeviceId('device-uuid-12345', 1).length, 64);
  assert.throws(() => hashDeviceId('short', 1));
});

test('findTimeClashes detects faculty, room, and division conflicts while allowing parallel lab batches', () => {
  const existing = [
    {
      id: 1,
      academicYearId: 2,
      facultyId: 10,
      facultyName: 'Savan K Patel',
      subjectCode: 'U33A3DBM',
      divisionId: 4,
      divisionName: 'III-A',
      teachingGroupId: 7, // B1 lab
      dayOfWeek: 1,
      startTime: '09:00',
      endTime: '11:00',
      roomCode: 'L7',
    },
  ];

  // Different faculty, different room, different lab batch (B2 = 8) at same time -> NO clash
  const parallelLab = findTimeClashes(existing, {
    academicYearId: 2,
    facultyId: 11,
    divisionId: 4,
    teachingGroupId: 8,
    dayOfWeek: 1,
    startTime: '09:30',
    endTime: '10:30',
    roomCode: 'L8',
  });
  assert.equal(parallelLab.length, 0);

  // Same faculty + same room overlap -> FACULTY_CLASH & ROOM_CLASH
  const doubleBooked = findTimeClashes(existing, {
    academicYearId: 2,
    facultyId: 10,
    divisionId: 5,
    teachingGroupId: null,
    dayOfWeek: 1,
    startTime: '10:00',
    endTime: '11:30',
    roomCode: 'l7',
  });
  assert.equal(doubleBooked.some((c) => c.type === 'FACULTY_CLASH'), true);
  assert.equal(doubleBooked.some((c) => c.type === 'ROOM_CLASH'), true);

  // Adjacent non-overlapping slot (11:00-12:00) -> NO clash
  const adjacent = findTimeClashes(existing, {
    academicYearId: 2,
    facultyId: 10,
    divisionId: 4,
    teachingGroupId: null,
    dayOfWeek: 1,
    startTime: '11:00',
    endTime: '12:00',
    roomCode: 'L7',
  });
  assert.equal(adjacent.length, 0);
  assert.equal(normalizeTime('9:05'), '09:05');
});

test('formatLocalDate preserves local calendar date across positive UTC offsets', () => {
  const localMidnight = new Date(2026, 11, 12, 0, 0, 0);
  assert.equal(formatLocalDate(localMidnight), '2026-12-12');
  assert.equal(formatLocalDate('2026-12-12T00:00:00.000Z'), '2026-12-12');
});
