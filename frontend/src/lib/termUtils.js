/**
 * Shared client-side term helpers. Semester parity is derived, never stored:
 * ODD = 1/3/5/7 and EVEN = 2/4/6/8.
 */

export const TERM_OPTIONS = [
  { value: 'ODD', label: 'Odd' },
  { value: 'EVEN', label: 'Even' },
];

export function normalizeTerm(value) {
  const raw = String(value ?? '').trim().toUpperCase();
  return raw === 'ODD' || raw === 'EVEN' ? raw : null;
}

export function termDisplayName(value) {
  const term = normalizeTerm(value);
  return term === 'ODD' ? 'Odd' : term === 'EVEN' ? 'Even' : 'All';
}

export function termFromSemester(semester) {
  const num = Number(semester);
  if (!Number.isInteger(num) || num < 1) return null;
  return num % 2 === 1 ? 'ODD' : 'EVEN';
}

export function semestersForTerm(value, maxSemester = 8) {
  const term = normalizeTerm(value);
  const max = Math.max(1, Number(maxSemester) || 8);
  const list = [];
  for (let semester = 1; semester <= max; semester += 1) {
    if (!term || termFromSemester(semester) === term) list.push(semester);
  }
  return list;
}

export function semesterMatchesTerm(semester, value) {
  const term = normalizeTerm(value);
  if (!term) return true;
  return termFromSemester(semester) === term;
}

function normalizeBatch(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * Groups subjects by admission batch. Each group is labelled, and subjects from
 * different batches never share a group.
 */
export function groupSubjectsByBatch(subjects = []) {
  const groups = new Map();
  for (const subject of subjects) {
    const batch = normalizeBatch(subject.admissionBatch);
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
        String(a.code || '').localeCompare(String(b.code || ''))
      ),
    }));
}

export function subjectGroupsForDivision(subjects, division) {
  const groups = groupSubjectsByBatch(subjects);
  const holderBatch = normalizeBatch(division?.admissionBatch);
  if (!holderBatch) return groups;
  return groups.filter((group) => group.batch === holderBatch);
}

export function termLabelForSubject(subject) {
  if (!subject?.termType) return 'Unassigned term';
  const year = subject.termAcademicYearLabel ? ` · ${subject.termAcademicYearLabel}` : '';
  return `${termDisplayName(subject.termType)} term${year}`;
}
