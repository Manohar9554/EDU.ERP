const assert = require('node:assert/strict');
const test = require('node:test');
const db = require('../config/db');
const {
  createAllocation,
  deleteAllocation,
  deriveUnassignedClasses,
  endAllocation,
  updateAllocation,
} = require('../services/hodAssignmentService');
const { startFacultySession } = require('../services/attendanceSessionService');
const { reopenScoreSheet, saveScoreDraft } = require('../services/facultyScoreService');
const { notifyMarksForSheet } = require('../services/notificationService');

function buildAllocationHarness(t) {
  const state = {
    deptId: 1,
    hodUserId: 17,
    nextAllocationId: 100,
    faculty: [
      { id: 19, name: 'Nilesh B. Patel', short_code: 'NBP', max_weekly_hours: 18, department_id: 1, is_active: true, role: 'FACULTY' },
      { id: 20, name: 'Swati V. Patel', short_code: 'SVP', max_weekly_hours: 8, department_id: 1, is_active: true, role: 'FACULTY' },
      { id: 21, name: 'Rina K. Patel', short_code: 'RKP', max_weekly_hours: 18, department_id: 1, is_active: true, role: 'FACULTY' },
    ],
    subjects: [
      {
        id: 2,
        code: 'U33A1OOP',
        name: 'Object Oriented Concepts and Programming',
        department_id: 1,
        program_id: 1,
        semester: 3,
        admission_batch: '2024-25',
        has_practical: true,
        ce_max: 50,
        see_max: 50,
        total_marks: 100,
      },
      {
        id: 3,
        code: 'U33A2DFS',
        name: 'Data and File Structure',
        department_id: 1,
        program_id: 1,
        semester: 3,
        admission_batch: '2024-25',
        has_practical: true,
        ce_max: 50,
        see_max: 50,
        total_marks: 100,
      },
      {
        id: 4,
        code: 'U31A1LDP',
        name: 'Logic Development with Programming',
        department_id: 1,
        program_id: 1,
        semester: 1,
        admission_batch: '2025-26',
        has_practical: true,
        ce_max: 50,
        see_max: 50,
        total_marks: 100,
      },
    ],
    divisions: [
      { id: 1, name: 'III-A', program_id: 1, semester: 3, admission_batch: '2024-25', academic_year_id: 2, department_id: 1 },
    ],
    teachingGroups: [{ id: 1, division_id: 1, code: 'B1', group_type: 'LAB_BATCH' }],
    term: {
      id: 3,
      academic_year_id: 2,
      academic_year_label: '2026-27',
      term_type: 'ODD',
      starts_on: '2026-07-01',
      ends_on: '2026-12-31',
      is_active: true,
    },
    workloadRule: { id: 1, department_id: null, default_max_weekly_hours: 18, enforce_hard_cap: true },
    allocations: [],
    timetableSlots: [],
    audits: [],
    deletedQueries: [],
  };

  const formatFetchedRow = (row) => {
    const fac = state.faculty.find((f) => f.id === row.faculty_id);
    const sub = state.subjects.find((s) => s.id === row.subject_id);
    const div = state.divisions.find((d) => d.id === row.division_id);
    const tg = state.teachingGroups.find((g) => g.id === row.teaching_group_id);
    const activeTermHours = state.allocations
      .filter((a) => a.faculty_id === row.faculty_id && a.is_active && a.term_id === row.term_id)
      .reduce((sum, a) => sum + Number(a.weekly_hours), 0);

    return {
      ...row,
      academic_year_label: '2026-27',
      term_type: 'ODD',
      term_academic_year_label: '2026-27',
      faculty_name: fac.name,
      faculty_code: fac.short_code,
      faculty_max_hours: fac.max_weekly_hours,
      faculty_allocated_hours: activeTermHours,
      subject_code: sub.code,
      subject_name: sub.name,
      subject_admission_batch: sub.admission_batch,
      division_name: div.name,
      division_admission_batch: div.admission_batch,
      semester: div.semester,
      program_id: 1,
      program_code: 'BCA',
      program_name: 'BCA (Hons)',
      teaching_group_code: tg?.code || null,
      teaching_group_type: tg?.group_type || null,
    };
  };

  const runSql = async (sql, params = []) => {
    if (sql.includes('DELETE FROM class_allocations')) {
      state.deletedQueries.push(sql);
      throw new Error('DELETE FROM class_allocations is forbidden in Phase 2');
    }
    if (sql.includes('FROM departments d')) {
      return Number(params[0]) === state.hodUserId ? { rowCount: 1, rows: [{ id: state.deptId }] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('FROM users u') && sql.includes('JOIN faculty_profiles fp')) {
      const f = state.faculty.find((x) => x.id === Number(params[0]) && x.department_id === Number(params[1]));
      return f ? { rowCount: 1, rows: [f] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('FROM subjects') && sql.includes('WHERE id = $1 AND department_id = $2')) {
      const s = state.subjects.find((x) => x.id === Number(params[0]) && x.department_id === Number(params[1]));
      return s ? { rowCount: 1, rows: [s] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('FROM divisions d') && sql.includes('JOIN programs p')) {
      const d = state.divisions.find((x) => x.id === Number(params[0]) && x.department_id === Number(params[1]));
      return d ? { rowCount: 1, rows: [d] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('FROM teaching_groups')) {
      const tg = state.teachingGroups.find((x) => x.id === Number(params[0]) && x.division_id === Number(params[1]));
      return tg ? { rowCount: 1, rows: [tg] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('FROM academic_years WHERE id = $1')) {
      return {
        rowCount: 1,
        rows: [{ id: 2, label: '2026-27', starts_on: '2026-07-01', ends_on: '2027-06-30' }],
      };
    }
    if (sql.includes('INSERT INTO academic_terms')) {
      return { rowCount: 0, rows: [] };
    }
    if (sql.includes('FROM academic_terms t')) {
      return { rowCount: 1, rows: [state.term] };
    }
    if (sql.includes('FROM workload_settings ws')) {
      return { rowCount: 1, rows: [state.workloadRule] };
    }
    if (sql.includes("ca.role = 'PRIMARY'") && sql.includes('ca.is_active = TRUE')) {
      const [subjectId, divisionId, groupId, excludeId] = params;
      const conflict = state.allocations.find(
        (a) =>
          a.subject_id === Number(subjectId) &&
          a.division_id === Number(divisionId) &&
          Number(a.teaching_group_id || 0) === Number(groupId || 0) &&
          a.is_active === true &&
          a.role === 'PRIMARY' &&
          (!excludeId || a.id !== Number(excludeId))
      );
      if (!conflict) return { rowCount: 0, rows: [] };
      const fac = state.faculty.find((f) => f.id === conflict.faculty_id);
      return { rowCount: 1, rows: [{ id: conflict.id, faculty_name: fac?.name || 'Faculty' }] };
    }
    if (sql.includes('SELECT ca.id, ca.role') && sql.includes('ca.faculty_id = $4')) {
      const [subjectId, divisionId, groupId, facultyId, excludeId] = params;
      const conflict = state.allocations.find(
        (a) =>
          a.subject_id === Number(subjectId) &&
          a.division_id === Number(divisionId) &&
          Number(a.teaching_group_id || 0) === Number(groupId || 0) &&
          a.faculty_id === Number(facultyId) &&
          a.is_active === true &&
          (!excludeId || a.id !== Number(excludeId))
      );
      return conflict ? { rowCount: 1, rows: [{ id: conflict.id, role: conflict.role }] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('COALESCE(SUM(ca.weekly_hours), 0)::int AS current_hours')) {
      const [facultyId, termId] = params;
      const sum = state.allocations
        .filter((a) => a.faculty_id === Number(facultyId) && a.term_id === Number(termId) && a.is_active === true)
        .reduce((acc, a) => acc + Number(a.weekly_hours), 0);
      return { rowCount: 1, rows: [{ current_hours: sum }] };
    }
    if (sql.includes('INSERT INTO class_allocations')) {
      const id = ++state.nextAllocationId;
      const today = '2026-12-13';
      const newRow = {
        id,
        academic_year_id: params[0],
        term_id: params[1],
        faculty_id: params[2],
        subject_id: params[3],
        division_id: params[4],
        teaching_group_id: params[5],
        room_code: params[6],
        weekly_hours: Number(params[7]),
        role: params[8],
        is_active: true,
        effective_from: today,
        effective_to: null,
        created_by: params[9],
        created_at: new Date().toISOString(),
      };
      state.allocations.push(newRow);
      return { rowCount: 1, rows: [{ id }] };
    }
    if (sql.includes('WHERE ca.id = $1 AND s.department_id = $2')) {
      const found = state.allocations.find((a) => a.id === Number(params[0]));
      if (!found) return { rowCount: 0, rows: [] };
      const sub = state.subjects.find((s) => s.id === found.subject_id);
      if (sub?.department_id !== Number(params[1])) return { rowCount: 0, rows: [] };
      return { rowCount: 1, rows: [formatFetchedRow(found)] };
    }
    if (sql.includes('FROM timetable_slots') && sql.includes('WHERE allocation_id = $1')) {
      const linked = state.timetableSlots.filter((s) => s.allocation_id === Number(params[0]));
      return { rowCount: linked.length, rows: linked };
    }
    if (sql.includes('FROM timetable_slots') && sql.includes('day_of_week = $2')) {
      const [facultyId, dayOfWeek, candEnd, candStart, excludedSlotIds] = params;
      const clash = state.timetableSlots.find(
        (s) =>
          s.faculty_id === Number(facultyId) &&
          s.day_of_week === Number(dayOfWeek) &&
          s.start_time < candEnd &&
          candStart < s.end_time &&
          !excludedSlotIds.includes(s.id)
      );
      return clash ? { rowCount: 1, rows: [{ id: clash.id }] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('UPDATE timetable_slots')) {
      const [oldAllocId, newAllocId, newFacultyId] = params;
      for (const s of state.timetableSlots) {
        if (s.allocation_id === Number(oldAllocId)) {
          s.allocation_id = Number(newAllocId);
          s.faculty_id = Number(newFacultyId);
        }
      }
      return { rowCount: 1, rows: [] };
    }
    if (sql.includes('UPDATE class_allocations') && sql.includes('is_active = FALSE')) {
      const target = state.allocations.find((a) => a.id === Number(params[0]));
      if (target) {
        target.is_active = false;
        target.effective_to = '2026-12-13';
      }
      return { rowCount: target ? 1 : 0, rows: [] };
    }
    if (sql.includes('INSERT INTO audit_logs')) {
      state.audits.push({
        action: params[2],
        entityType: params[3],
        entityId: params[4],
        details: JSON.parse(params[5]),
      });
      return { rowCount: 1, rows: [] };
    }
    throw new Error(`Unexpected SQL in phase2Allocations test: ${sql}`);
  };

  const qMock = t.mock.method(db, 'query', runSql);
  const txMock = t.mock.method(db, 'withTransaction', async (fn) => fn({ query: runSql }));
  t.after(() => {
    qMock.mock.restore();
    txMock.mock.restore();
  });

  return state;
}

test('Phase 2: co-teaching allows PRIMARY + CO_TEACHER, blocks second active PRIMARY and duplicate faculty on same class', async (t) => {
  const state = buildAllocationHarness(t);
  const actor = { id: state.hodUserId, role: 'HOD', ipAddress: '127.0.0.1' };

  const primary = await createAllocation(
    { subjectId: 2, divisionId: 1, facultyId: 19, weeklyHours: 4, role: 'PRIMARY', roomCode: 'L7' },
    actor
  );
  assert.equal(primary.allocation.role, 'PRIMARY');
  assert.equal(primary.allocation.isActive, true);

  // Co-teacher on same (subject, division, group) succeeds
  const coTeacher = await createAllocation(
    { subjectId: 2, divisionId: 1, facultyId: 20, weeklyHours: 4, role: 'CO_TEACHER', roomCode: 'C2' },
    actor
  );
  assert.equal(coTeacher.allocation.role, 'CO_TEACHER');
  assert.equal(coTeacher.allocation.facultyAllocatedHours, 4);

  // Second active PRIMARY on same class is rejected (409 ALLOCATION_CONFLICT)
  await assert.rejects(
    () => createAllocation({ subjectId: 2, divisionId: 1, facultyId: 21, weeklyHours: 4, role: 'PRIMARY' }, actor),
    (err) => err.status === 409 && err.code === 'ALLOCATION_CONFLICT'
  );

  // Same faculty already assigned as PRIMARY cannot also be added as CO_TEACHER on same class
  await assert.rejects(
    () => createAllocation({ subjectId: 2, divisionId: 1, facultyId: 19, weeklyHours: 2, role: 'CO_TEACHER' }, actor),
    (err) => err.status === 409 && err.code === 'ALLOCATION_CONFLICT'
  );
});

test('Phase 2: ending then reassigning preserves old rows as history, respects linked timetable slots, and never deletes rows', async (t) => {
  const state = buildAllocationHarness(t);
  const actor = { id: state.hodUserId, role: 'HOD', ipAddress: '127.0.0.1' };

  const first = await createAllocation(
    { subjectId: 2, divisionId: 1, facultyId: 19, weeklyHours: 4, role: 'PRIMARY', roomCode: 'L7' },
    actor
  );
  const firstId = first.allocation.id;

  // Link a timetable slot to firstId: ending directly must block with TIMETABLE_SLOTS_LINKED
  state.timetableSlots.push({
    id: 50,
    allocation_id: firstId,
    academic_year_id: 2,
    faculty_id: 19,
    day_of_week: 1,
    start_time: '09:00',
    end_time: '10:00',
  });
  await assert.rejects(
    () => endAllocation(firstId, actor),
    (err) => err.status === 409 && err.code === 'TIMETABLE_SLOTS_LINKED'
  );

  // Reassigning faculty via updateAllocation ends the old row and inserts a new active row + relinks slot
  const reassigned = await updateAllocation(firstId, { facultyId: 21 }, actor);
  assert.notEqual(reassigned.allocation.id, firstId);
  assert.equal(reassigned.allocation.facultyId, 21);
  assert.equal(reassigned.allocation.isActive, true);

  const oldRow = state.allocations.find((a) => a.id === firstId);
  assert.equal(oldRow.is_active, false);
  assert.ok(oldRow.effective_to);
  assert.equal(state.timetableSlots[0].allocation_id, reassigned.allocation.id);
  assert.equal(state.timetableSlots[0].faculty_id, 21);
  assert.equal(state.audits.at(-1).action, 'ALLOCATION_REASSIGNED');

  // Clear linked timetable slot then soft-end via deleteAllocation alias
  state.timetableSlots.length = 0;
  const ended = await deleteAllocation(reassigned.allocation.id, actor);
  assert.equal(ended.ended, true);
  assert.equal(state.deletedQueries.length, 0);
  assert.equal(state.allocations.length, 2);
  assert.equal(state.audits.at(-1).action, 'ALLOCATION_ENDED');

  // Re-assigning the original faculty as fresh PRIMARY succeeds once old allocation has ended
  const third = await createAllocation(
    { subjectId: 2, divisionId: 1, facultyId: 19, weeklyHours: 4, role: 'PRIMARY', roomCode: 'L7' },
    actor
  );
  assert.equal(third.allocation.isActive, true);
  assert.equal(state.allocations.length, 3);
});

test('Phase 2: per-term workload cap includes CO_TEACHER hours and excludes ended assignments', async (t) => {
  const state = buildAllocationHarness(t);
  const actor = { id: state.hodUserId, role: 'HOD', ipAddress: '127.0.0.1' };

  // Faculty 20 has max_weekly_hours = 8
  const co1 = await createAllocation(
    { subjectId: 2, divisionId: 1, facultyId: 20, weeklyHours: 6, role: 'CO_TEACHER' },
    actor
  );

  // Adding another 4h CO_TEACHER in the same term pushes faculty 20 to 10/8 -> blocked!
  await assert.rejects(
    () =>
      createAllocation(
        { subjectId: 3, divisionId: 1, facultyId: 20, weeklyHours: 4, role: 'CO_TEACHER' },
        actor
      ),
    (err) => err.status === 409 && err.code === 'WORKLOAD_CAP_EXCEEDED'
  );

  // Ending the 6h CO_TEACHER releases those hours immediately
  await endAllocation(co1.allocation.id, actor);

  const fresh = await createAllocation(
    { subjectId: 3, divisionId: 1, facultyId: 20, weeklyHours: 4, role: 'CO_TEACHER' },
    actor
  );
  assert.equal(fresh.allocation.facultyAllocatedHours, 4);
});

test('Phase 2: deriveUnassignedClasses flags batch-matching classes without active PRIMARY', () => {
  const divisions = [
    { id: 1, programId: 1, programName: 'BCA', semester: 3, name: 'III-A', admissionBatch: '2024-25', academicYearId: 2 },
  ];
  const subjects = [
    { id: 2, code: 'U33A1OOP', name: 'OOP', programId: 1, semester: 3, admissionBatch: '2024-25', lectureHours: 2, practicalHours: 4 },
    { id: 3, code: 'U33A2DFS', name: 'DFS', programId: 1, semester: 3, admissionBatch: '2024-25', lectureHours: 2, practicalHours: 4 },
    { id: 9, code: 'U33X1NEW', name: 'Other Batch Sub', programId: 1, semester: 3, admissionBatch: '2025-26', lectureHours: 4, practicalHours: 0 },
  ];

  // Only U33A1OOP has an active PRIMARY allocation (note: CO_TEACHER does not satisfy PRIMARY)
  const unassigned = deriveUnassignedClasses({
    divisions,
    subjects,
    primaryAllocations: [{ divisionId: 1, subjectId: 2 }],
    term: 'ODD',
  });

  assert.equal(unassigned.length, 1);
  assert.equal(unassigned[0].subjectId, 3);
  assert.equal(unassigned[0].subjectCode, 'U33A2DFS');
  assert.equal(unassigned[0].weeklyHoursRecommended, 6);
});

test('Phase 2: ended allocations block attendance launch and score edits/reopen', async (t) => {
  const mockQuery = async (sql) => {
    if (sql.includes('FROM faculty_profiles') && sql.includes('WHERE fp.user_id = $1')) {
      return { rowCount: 1, rows: [{ department_id: 1 }] };
    }
    if (sql.includes('FROM class_allocations ca') && sql.includes('JOIN subjects s')) {
      return {
        rowCount: 1,
        rows: [
          {
            id: 55,
            allocation_id: 55,
            academic_year_id: 2,
            term_id: 3,
            faculty_id: 19,
            subject_id: 2,
            division_id: 1,
            teaching_group_id: null,
            department_id: 1,
            is_active: false,
            allocation_is_active: false,
            sheet_id: 9,
            sheet_status: 'SUBMITTED',
          },
        ],
      };
    }
    return { rowCount: 0, rows: [] };
  };

  const qMock = t.mock.method(db, 'query', mockQuery);
  const txMock = t.mock.method(db, 'withTransaction', async (fn) => fn({ query: mockQuery }));
  t.after(() => {
    qMock.mock.restore();
    txMock.mock.restore();
  });

  await assert.rejects(
    () => startFacultySession(19, { allocationId: 55, mode: 'MANUAL' }),
    (err) => err.status === 409 && err.code === 'ALLOCATION_ENDED'
  );

  await assert.rejects(
    () => saveScoreDraft(19, 55, { entries: [] }),
    (err) => err.status === 409 && err.code === 'ALLOCATION_ENDED'
  );

  await assert.rejects(
    () => reopenScoreSheet(19, 55),
    (err) => err.status === 409 && err.code === 'ALLOCATION_ENDED'
  );
});

test('Phase 2: co-teachers do not generate duplicate MARKS notifications for the same student and subject', async () => {
  const inserted = [];
  const fakeClient = {
    async query(sql) {
      if (sql.includes('FROM student_notifications') && sql.includes('WHERE subject_id = $1')) {
        if (inserted.length === 0) return { rowCount: 0, rows: [] };
        const last = inserted[inserted.length - 1];
        const parsed = JSON.parse(last.payload);
        return {
          rowCount: 1,
          rows: [
            {
              student_profile_id: last.studentProfileId,
              marks_signature: parsed.marksSignature,
              sheet_status: parsed.sheetStatus,
            },
          ],
        };
      }
      if (sql.includes('INSERT INTO student_notifications')) {
        return { rowCount: 1, rows: [] };
      }
      return { rowCount: 0, rows: [] };
    },
  };

  // Capture inserted payloads by wrapping query
  const origQuery = fakeClient.query;
  fakeClient.query = async (sql, params) => {
    if (sql.includes('INSERT INTO student_notifications')) {
      inserted.push({
        studentProfileId: params[0],
        allocationId: params[3],
        payload: params[6],
      });
    }
    return origQuery(sql, params);
  };

  const fields = [
    { k: 'assignment', label: 'Assignment', max: 5 },
    { k: 'int1', label: 'Internal 1', max: 20 },
  ];
  const entries = [{ studentProfileId: 7, cleanMarks: { assignment: '5', int1: '18' } }];
  const previousMarksMap = new Map([[7, { assignment: '5', int1: '18' }]]);

  // Primary faculty sends SAVE_NOTIFY (allocation 10)
  const firstCount = await notifyMarksForSheet(fakeClient, {
    actorUserId: 19,
    alloc: { allocation_id: 10, department_id: 1, subject_id: 2, subject_code: 'U33A1OOP', subject_name: 'OOP' },
    sheetId: 1,
    subjectType: 'practical',
    subjectTotal: 100,
    fields,
    nextStatus: 'DRAFT',
    previousMarksMap: new Map(),
    entries,
    notifyMode: 'SAVE_NOTIFY',
  });
  assert.equal(firstCount, 1);

  // Co-teacher sends SAVE_NOTIFY for the exact same subject + student marks (allocation 11) -> 0 duplicates!
  const dupDraftCount = await notifyMarksForSheet(fakeClient, {
    actorUserId: 20,
    alloc: { allocation_id: 11, department_id: 1, subject_id: 2, subject_code: 'U33A1OOP', subject_name: 'OOP' },
    sheetId: 2,
    subjectType: 'practical',
    subjectTotal: 100,
    fields,
    nextStatus: 'DRAFT',
    previousMarksMap,
    entries,
    notifyMode: 'SAVE_NOTIFY',
  });
  assert.equal(dupDraftCount, 0);
  assert.equal(inserted.length, 1);
});
