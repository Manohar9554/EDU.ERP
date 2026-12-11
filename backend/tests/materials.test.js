const assert = require('node:assert/strict');
const test = require('node:test');
const {
  sanitizeUnitFolder,
  sanitizeDisplayFileName,
  formatMaterialRow,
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
