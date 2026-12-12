/**
 * Academic term helpers shared by HOD assignments, faculty portals, and admin APIs.
 * Semester parity is always derived: 1/3/5/7 are ODD and 2/4/6/8 are EVEN.
 */
const { AppError } = require('../middleware/errorHandler');
const { normalizeBatch } = require('./batchScope');

const TERM_TYPES = ['ODD', 'EVEN'];
const TERM_FILTERS = ['ODD', 'EVEN', 'ALL'];

const ALLOCATION_SORT_COLUMNS = Object.freeze({
  semester: 'd.semester',
  subject_code: 's.code',
  subject_name: 's.name',
  faculty_name: 'u.name',
  division: 'd.name',
  weekly_hours: 'ca.weekly_hours',
});

const ALLOCATION_SORT_KEYS = Object.freeze(Object.keys(ALLOCATION_SORT_COLUMNS));
const ALLOCATION_DEFAULT_SORT = 'semester';
const ALLOCATION_DEFAULT_ORDER = 'asc';

function termTypeFromSemester(semester) {
  const num = Number(semester);
  if (!Number.isInteger(num) || num < 1) {
    throw new AppError(400, 'VALIDATION_ERROR', 'semester must be a positive integer.');
  }
  return num % 2 === 1 ? 'ODD' : 'EVEN';
}

function termDisplayName(termType) {
  if (termType === 'ODD') return 'Odd';
  if (termType === 'EVEN') return 'Even';
  return 'All';
}

function normalizeTermType(value) {
  const raw = String(value ?? '').trim().toUpperCase();
  if (!TERM_TYPES.includes(raw)) {
    throw new AppError(400, 'INVALID_TERM', 'term must be odd, even, or all.');
  }
  return raw;
}

function normalizeTermFilter(value) {
  if (value === undefined || value === null || value === '') return 'ALL';
  const raw = String(value).trim().toUpperCase();
  if (!TERM_FILTERS.includes(raw)) {
    throw new AppError(400, 'INVALID_TERM', 'term must be odd, even, or all.');
  }
  return raw;
}

/**
 * Rejects a semester/term mismatch with a message that states the semester's real parity.
 * Example: assertSemesterMatchesTerm(3, 'EVEN') -> "Semester 3 is an Odd-term semester."
 */
function assertSemesterMatchesTerm(semester, termType) {
  const expected = termTypeFromSemester(semester);
  if (termType && termType !== 'ALL' && expected !== normalizeTermType(termType)) {
    throw new AppError(
      400,
      'TERM_MISMATCH',
      `Semester ${Number(semester)} is an ${termDisplayName(expected)}-term semester.`
    );
  }
  return expected;
}

function semestersForTerm(termType, maxSemester = 8) {
  const max = Math.max(1, Number(maxSemester) || 8);
  const type = termType ? normalizeTermFilter(termType) : 'ALL';
  const options = [];
  for (let semester = 1; semester <= max; semester += 1) {
    if (type === 'ALL' || termTypeFromSemester(semester) === type) {
      options.push(semester);
    }
  }
  return options;
}

/**
 * Resolves and whitelists the allocation sort key. Raw sort input never reaches SQL.
 */
function resolveAllocationSort(sort = ALLOCATION_DEFAULT_SORT, order = ALLOCATION_DEFAULT_ORDER) {
  const key = String(sort ?? ALLOCATION_DEFAULT_SORT).trim().toLowerCase();
  const column = ALLOCATION_SORT_COLUMNS[key];
  if (!column) {
    throw new AppError(
      400,
      'INVALID_SORT',
      `sort must be one of: ${ALLOCATION_SORT_KEYS.join(', ')}.`
    );
  }

  const direction = String(order ?? ALLOCATION_DEFAULT_ORDER).trim().toLowerCase();
  if (!['asc', 'desc'].includes(direction)) {
    throw new AppError(400, 'INVALID_ORDER', 'order must be asc or desc.');
  }

  return { key, column, direction: direction.toUpperCase() };
}

function buildAllocationOrder(sort = ALLOCATION_DEFAULT_SORT, order = ALLOCATION_DEFAULT_ORDER) {
  const { column, direction } = resolveAllocationSort(sort, order);
  return `ORDER BY ${column} ${direction} NULLS LAST, s.code ASC, d.name ASC, ca.id ASC`;
}

/**
 * Groups subjects by admission batch for divisions that do not carry a batch.
 * Each group is labelled and never mixes subjects from another batch.
 */
function groupSubjectsByBatch(subjects = []) {
  const groups = new Map();
  for (const subject of subjects) {
    const batch = normalizeBatch(subject.admissionBatch ?? subject.admission_batch);
    const key = batch || 'UNASSIGNED';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(subject);
  }

  return [...groups.entries()]
    .sort(([left], [right]) => {
      if (left === 'UNASSIGNED') return 1;
      if (right === 'UNASSIGNED') return -1;
      return left.localeCompare(right);
    })
    .map(([key, list]) => ({
      batch: key === 'UNASSIGNED' ? null : key,
      key,
      label: key === 'UNASSIGNED' ? 'Unassigned batch' : `Batch ${key}`,
      subjects: [...list].sort((a, b) =>
        String(a.code ?? a.subjectCode ?? '').localeCompare(String(b.code ?? b.subjectCode ?? ''))
      ),
    }));
}

/**
 * Subjects offered to a division: exact batch match when the division has a batch,
 * otherwise grouped per batch so the UI can present labelled, non-mixed lists.
 */
function subjectsForDivision(subjects, division) {
  const holderBatch = normalizeBatch(division?.admissionBatch ?? division?.admission_batch);
  const groups = groupSubjectsByBatch(subjects);
  if (!holderBatch) return groups;
  return groups.filter((group) => group.batch === holderBatch);
}

/**
 * Per-term workload helper used by tests and the HOD workload preview.
 */
function computeTermWorkload(allocations = [], termId) {
  if (termId === null || termId === undefined) return 0;
  return allocations.reduce((total, row) => {
    const rowTermId = row.termId ?? row.term_id;
    if (rowTermId !== termId) return total;
    return total + Number(row.weeklyHours ?? row.weekly_hours ?? 0);
  }, 0);
}

module.exports = {
  ALLOCATION_DEFAULT_ORDER,
  ALLOCATION_DEFAULT_SORT,
  ALLOCATION_SORT_KEYS,
  TERM_FILTERS,
  TERM_TYPES,
  assertSemesterMatchesTerm,
  buildAllocationOrder,
  computeTermWorkload,
  groupSubjectsByBatch,
  normalizeTermFilter,
  normalizeTermType,
  resolveAllocationSort,
  semesterParity: termTypeFromSemester,
  semestersForTerm,
  subjectsForDivision,
  termDisplayName,
  termTypeFromSemester,
};
