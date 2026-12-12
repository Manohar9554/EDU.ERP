const assert = require('node:assert/strict');
const test = require('node:test');
const db = require('../config/db');
const {
  sanitizeUnitFolder,
  sanitizeDisplayFileName,
  formatMaterialRow,
  assertFacultyAssignedToSubject,
  getFacultyMaterialsWorkspace,
  createMaterial,
  updateMaterial,
  deleteMaterial,
  getStudentMaterialsWorkspace,
} = require('../services/materialsService');

test('sanitizeUnitFolder trims whitespace and defaults empty input to General', () => {
  assert.equal(sanitizeUnitFolder('  Unit 2   Normalization  '), 'Unit 2 Normalization');
  assert.equal(sanitizeUnitFolder('   '), 'General');
  assert.equal(sanitizeUnitFolder(null), 'General');
});

test('sanitizeDisplayFileName strips path traversal and header-breaking characters', () => {
  assert.equal(sanitizeDisplayFileName('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeDisplayFileName('DBMS\n"Notes".pdf'), 'DBMS__Notes_.pdf');
});

test('formatMaterialRow flags current vs previous semester for backlog revision', () => {
  const base = {
    id: 5,
    department_id: 1,
    academic_year_id: 2,
    academic_year_label: '2026-27',
    program_id: 1,
    program_code: 'BCA',
    program_name: 'BCA (Hons)',
    subject_id: 10,
    subject_code: 'U32A1PFS',
    subject_name: 'Programming Fundamentals',
    unit_folder: 'Unit 1',
    title: 'Pointers & Arrays Notes',
    description: 'Revision PDF',
    material_type: 'NOTES',
    file_name: 'unit1.pdf',
    mime_type: 'application/pdf',
    file_size_bytes: '204800',
    uploaded_by: 19,
    uploaded_by_name: 'Neha B Patel',
    created_at: '2026-12-11T00:00:00Z',
    updated_at: '2026-12-11T00:00:00Z',
  };

  const prev = formatMaterialRow({ ...base, semester: 1 }, 3);
  assert.equal(prev.isCurrentSemester, false);
  assert.equal(prev.isPreviousSemester, true);
  assert.equal(prev.fileSizeBytes, 204800);

  const cur = formatMaterialRow({ ...base, semester: 3 }, 3);
  assert.equal(cur.isCurrentSemester, true);
  assert.equal(cur.isPreviousSemester, false);
});

function setupMaterialsHarness(t) {
  const state = {
    departmentId: 1,
    hodUserId: 20,
    facultyA: 19,
    facultyB: 21,
    studentUserId: 25,
    studentProfileId: 7,
    activeAcademicYearId: 2,
    activeTermId: 3,
    subjects: [
      { id: 2, code: 'U33A1OOP', name: 'OOP', department_id: 1, program_id: 1, semester: 3, admission_batch: '2024-25', program_code: 'BCA' },
      { id: 3, code: 'U33A2DFS', name: 'DFS', department_id: 1, program_id: 1, semester: 3, admission_batch: '2024-25', program_code: 'BCA' },
    ],
    allocations: [
      { id: 10, faculty_id: 19, subject_id: 2, academic_year_id: 2, term_id: 3, ay_active: true, term_active: true },
    ],
    materials: [],
    audits: [],
    nextMaterialId: 100,
  };

  const runSql = async (sql, params = []) => {
    if (sql.includes('SELECT id FROM departments WHERE hod_user_id')) {
      return Number(params[0]) === state.hodUserId ? { rowCount: 1, rows: [{ id: state.departmentId }] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('SELECT department_id FROM faculty_profiles WHERE user_id')) {
      return { rowCount: 1, rows: [{ department_id: state.departmentId }] };
    }
    if (sql.includes('FROM class_allocations ca') && sql.includes('ay.is_active = TRUE')) {
      const [facultyId, subjectId] = params;
      const found = state.allocations.find(
        (a) => a.faculty_id === Number(facultyId) && a.subject_id === Number(subjectId) && a.ay_active && a.term_active
      );
      return found ? { rowCount: 1, rows: [{ id: found.id }] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('FROM subjects s') && sql.includes('JOIN class_allocations ca')) {
      const [deptId, facultyId] = params;
      const rows = state.subjects.filter(
        (s) =>
          s.department_id === deptId &&
          state.allocations.some((a) => a.faculty_id === Number(facultyId) && a.subject_id === s.id && a.ay_active && a.term_active)
      );
      return { rowCount: rows.length, rows };
    }
    if (sql.includes('SELECT id, program_id, semester') && sql.includes('FROM subjects WHERE id = $1')) {
      const [sid, deptId] = params;
      const found = state.subjects.find((s) => s.id === Number(sid) && s.department_id === Number(deptId));
      return found ? { rowCount: 1, rows: [found] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('INSERT INTO study_materials')) {
      state.nextMaterialId += 1;
      const subj = state.subjects.find((s) => s.id === Number(params[4]));
      const row = {
        id: state.nextMaterialId,
        department_id: params[0],
        academic_year_id: params[1],
        academic_year_label: '2026-27',
        program_id: params[2],
        program_code: 'BCA',
        program_name: 'BCA',
        semester: params[3],
        subject_id: params[4],
        subject_code: subj?.code || 'SUB',
        subject_name: subj?.name || 'Subject',
        subject_admission_batch: subj?.admission_batch || null,
        unit_folder: params[5],
        title: params[6],
        description: params[7],
        material_type: params[8],
        file_name: params[9],
        stored_name: params[10],
        mime_type: params[11],
        file_size_bytes: params[12],
        uploaded_by: params[13],
        uploaded_by_name: 'Faculty A',
        created_at: '2026-12-12T10:00:00Z',
        updated_at: '2026-12-12T10:00:00Z',
      };
      state.materials.push(row);
      return { rowCount: 1, rows: [{ id: row.id }] };
    }
    if (sql.includes('SELECT * FROM study_materials WHERE id = $1') || sql.includes('SELECT id, uploaded_by, subject_id')) {
      const [id, deptId] = params;
      const found = state.materials.find((m) => m.id === Number(id) && m.department_id === Number(deptId));
      return found ? { rowCount: 1, rows: [found] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('UPDATE study_materials')) {
      const m = state.materials.find((x) => x.id === Number(params[0]));
      const subj = state.subjects.find((s) => s.id === Number(params[4]));
      Object.assign(m, {
        academic_year_id: params[1],
        program_id: params[2],
        semester: params[3],
        subject_id: params[4],
        subject_code: subj?.code || m.subject_code,
        subject_name: subj?.name || m.subject_name,
        unit_folder: params[5],
        title: params[6],
        description: params[7],
        material_type: params[8],
        file_name: params[9],
        stored_name: params[10],
        mime_type: params[11],
        file_size_bytes: params[12],
      });
      return { rowCount: 1, rows: [] };
    }
    if (sql.includes('DELETE FROM study_materials WHERE id = $1')) {
      const idx = state.materials.findIndex((x) => x.id === Number(params[0]));
      if (idx >= 0) state.materials.splice(idx, 1);
      return { rowCount: 1, rows: [] };
    }
    if (sql.includes('SELECT sm.*, ay.label AS academic_year_label')) {
      const m = state.materials.find((x) => x.id === Number(params[0]));
      return m ? { rowCount: 1, rows: [m] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('FROM study_materials sm') && sql.includes('JOIN programs p ON p.id = sm.program_id')) {
      return { rowCount: state.materials.length, rows: [...state.materials] };
    }
    if (sql.includes('SELECT code, name FROM subjects WHERE id = $1')) {
      const s = state.subjects.find((x) => x.id === Number(params[0]));
      return s ? { rowCount: 1, rows: [{ code: s.code, name: s.name }] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('SELECT code, name, admission_batch FROM subjects WHERE id = $1')) {
      const s = state.subjects.find((x) => x.id === Number(params[0]));
      return s ? { rowCount: 1, rows: [s] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('SELECT sp.id, sp.program_id, sp.semester, sp.admission_batch')) {
      return {
        rowCount: 1,
        rows: [
          {
            id: state.studentProfileId,
            program_id: 1,
            semester: 3,
            admission_batch: '2024-25',
            department_id: 1,
            program_code: 'BCA',
            program_name: 'BCA',
          },
        ],
      };
    }
    if (sql.includes('SELECT sp.id') && sql.includes('FROM student_profiles sp')) {
      return { rowCount: 0, rows: [] };
    }
    if (sql.includes('academic_years')) {
      return { rowCount: 1, rows: [{ id: 2, label: '2026-27', is_active: true }] };
    }
    if (sql.includes('SELECT DISTINCT unit_folder FROM study_materials')) {
      return { rowCount: 0, rows: [] };
    }
    if (sql.includes('SELECT DISTINCT sm.unit_folder')) {
      return { rowCount: 0, rows: [] };
    }
    if (sql.includes('SELECT id, code, name, semester, admission_batch')) {
      return { rowCount: state.subjects.length, rows: state.subjects };
    }
    if (sql.includes('COUNT(*) FILTER (WHERE sm.semester = $2)')) {
      return {
        rowCount: 1,
        rows: [
          {
            total: state.materials.length,
            current_sem_count: state.materials.length,
            prev_sem_count: 0,
          },
        ],
      };
    }
    if (sql.includes('INSERT INTO audit_logs')) {
      state.audits.push({
        actorUserId: params[0],
        actorRole: params[1],
        action: params[2],
        entityType: params[3],
        entityId: params[4],
        details: JSON.parse(params[5]),
      });
      return { rowCount: 1, rows: [] };
    }
    throw new Error(`Unexpected SQL in materials test: ${sql}`);
  };

  const queryMock = t.mock.method(db, 'query', (sql, params) => runSql(sql, params));
  const txMock = t.mock.method(db, 'withTransaction', async (fn) => fn({ query: runSql }));
  t.after(() => {
    queryMock.mock.restore();
    txMock.mock.restore();
  });

  return state;
}

const SAMPLE_FILE = { originalname: 'unit1.pdf', filename: 'temp-unit1.pdf', mimetype: 'application/pdf', size: 1024 };

test('faculty upload succeeds for assigned subject and denies unassigned or forged subjects with audit log', async (t) => {
  const state = setupMaterialsHarness(t);

  // Assigned subject succeeds
  const created = await createMaterial(
    state.facultyA,
    { subjectId: 2, unitFolder: 'Unit 1', title: 'OOP Notes', materialType: 'NOTES' },
    SAMPLE_FILE
  );
  assert.equal(created.material.subjectId, 2);
  assert.equal(created.material.canEdit, true);
  assert.equal(state.audits.at(-1).action, 'MATERIAL_UPLOADED');

  // Unassigned subject in same department -> 403 SUBJECT_NOT_ASSIGNED + audit
  await assert.rejects(
    () =>
      createMaterial(
        state.facultyA,
        { subjectId: 3, unitFolder: 'Unit 1', title: 'DFS Notes', materialType: 'NOTES' },
        SAMPLE_FILE
      ),
    (err) => err.status === 403 && err.code === 'SUBJECT_NOT_ASSIGNED' && err.message === 'This subject is not assigned to you.'
  );
  assert.equal(state.audits.at(-1).action, 'MATERIAL_UPLOAD_DENIED');
  assert.equal(state.audits.at(-1).details.subjectId, 3);

  // Forged subjectId -> 403 SUBJECT_NOT_ASSIGNED + audit
  await assert.rejects(
    () =>
      createMaterial(
        state.facultyA,
        { subjectId: 999999, unitFolder: 'Unit 1', title: 'Forged', materialType: 'NOTES' },
        SAMPLE_FILE
      ),
    (err) => err.status === 403 && err.code === 'SUBJECT_NOT_ASSIGNED'
  );
  assert.equal(state.audits.at(-1).action, 'MATERIAL_UPLOAD_DENIED');
  assert.equal(state.audits.at(-1).details.subjectId, 999999);
});

test('faculty cannot move material to unassigned subject or alter another faculty upload; HOD and students behave correctly after allocation removal', async (t) => {
  const state = setupMaterialsHarness(t);

  const created = await createMaterial(
    state.facultyA,
    { subjectId: 2, unitFolder: 'Unit 1', title: 'OOP Week 1', materialType: 'NOTES' },
    SAMPLE_FILE
  );
  const materialId = created.material.id;

  // Moving own material to unassigned subject (id 3) is rejected
  await assert.rejects(
    () => updateMaterial(state.facultyA, materialId, { subjectId: 3, title: 'Moved OOP' }),
    (err) => err.status === 403 && err.code === 'SUBJECT_NOT_ASSIGNED'
  );
  assert.equal(state.audits.at(-1).action, 'MATERIAL_UPLOAD_DENIED');

  // Another faculty member cannot update or delete
  await assert.rejects(
    () => updateMaterial(state.facultyB, materialId, { title: 'Tampered' }),
    (err) => err.status === 403 && err.code === 'FORBIDDEN'
  );
  assert.equal(state.audits.at(-1).action, 'MATERIAL_UPLOAD_DENIED');

  await assert.rejects(
    () => deleteMaterial(state.facultyB, materialId),
    (err) => err.status === 403 && err.code === 'FORBIDDEN'
  );
  assert.equal(state.audits.at(-1).action, 'MATERIAL_UPLOAD_DENIED');

  // Remove allocation from facultyA -> workspace hides subject & sets canEdit = false,
  // edit and delete fail with 403, students still see file, and department HOD can still edit/delete.
  state.allocations = [];

  await assert.rejects(
    () => assertFacultyAssignedToSubject(state.facultyA, 2),
    (err) => err.status === 403 && err.code === 'SUBJECT_NOT_ASSIGNED'
  );

  const facultyWs = await getFacultyMaterialsWorkspace(state.facultyA);
  assert.equal(facultyWs.meta.subjects.length, 0);
  assert.equal(facultyWs.materials[0].canEdit, false);

  await assert.rejects(
    () => updateMaterial(state.facultyA, materialId, { title: 'After Unassign' }),
    (err) => err.status === 403 && err.code === 'SUBJECT_NOT_ASSIGNED'
  );
  await assert.rejects(
    () => deleteMaterial(state.facultyA, materialId),
    (err) => err.status === 403 && err.code === 'SUBJECT_NOT_ASSIGNED'
  );

  const studentWs = await getStudentMaterialsWorkspace(state.studentUserId);
  assert.equal(studentWs.materials.length, 1);
  assert.equal(studentWs.materials[0].id, materialId);

  // Department HOD can still manage and delete the orphaned material
  const hodUpdated = await updateMaterial(
    state.hodUserId,
    materialId,
    { title: 'HOD Curated OOP Notes' },
    null,
    { actorRole: 'HOD' }
  );
  assert.equal(hodUpdated.material.title, 'HOD Curated OOP Notes');
  const hodDeleted = await deleteMaterial(state.hodUserId, materialId, { actorRole: 'HOD' });
  assert.equal(hodDeleted.deletedId, materialId);
});
