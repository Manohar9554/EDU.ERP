export const RING_RADIUS = 56;
export const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function round1(value) {
  return Math.round((Number(value) + Number.EPSILON) * 10) / 10;
}

export function fmtScore(value) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  const rounded = round1(value);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function band(pct) {
  if (pct >= 90) return { key: 'safe', color: 'var(--safe-fg)', label: 'Excellent' };
  if (pct >= 75) return { key: 'info', color: 'var(--info-fg)', label: 'Good' };
  if (pct >= 60) return { key: 'warn', color: 'var(--warn-fg)', label: 'Satisfactory' };
  return { key: 'bad', color: 'var(--bad-fg)', label: 'Needs attention' };
}

export function parseMarkValue(raw, maxMarks) {
  const max = Number(maxMarks) || 0;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { entered: false, absent: false, raw: null, score: null, max };
  }
  const normalized = String(raw).trim().toUpperCase();
  if (normalized === 'AB' || normalized === 'A') {
    return { entered: true, absent: true, raw: 'AB', score: 0, max };
  }
  const numeric = Number(normalized);
  if (!Number.isFinite(numeric)) {
    return { entered: false, absent: false, raw: null, score: null, max };
  }
  return {
    entered: true,
    absent: false,
    raw: fmtScore(numeric),
    score: Math.max(0, max > 0 ? Math.min(max, numeric) : numeric),
    max,
  };
}

export function normalizeSubject(subject) {
  const fields = Array.isArray(subject.fields) ? subject.fields : [];
  const marks = subject.marks || {};

  const bestOfFields = fields.filter((f) => f.rule === 'best_of_input');
  const ia1Field =
    bestOfFields.find((f) => f.k === 'int1' || /ia[\s-]*1/i.test(f.label)) ||
    bestOfFields[0] ||
    null;
  const ia2Field =
    bestOfFields.find((f) => f.k === 'int2' || /ia[\s-]*2/i.test(f.label)) ||
    bestOfFields[1] ||
    null;

  const ia1 = ia1Field
    ? {
        key: ia1Field.k,
        roleKey: 'ia1',
        label: ia1Field.label || 'IA-1',
        ...parseMarkValue(marks[ia1Field.k], ia1Field.max),
      }
    : null;
  const ia2 = ia2Field
    ? {
        key: ia2Field.k,
        roleKey: 'ia2',
        label: ia2Field.label || 'IA-2',
        ...parseMarkValue(marks[ia2Field.k], ia2Field.max),
      }
    : null;

  const otherComponents = fields
    .filter((f) => f.rule !== 'best_of_input')
    .map((f) => ({
      key: f.k,
      label: f.label,
      rule: f.rule,
      ...parseMarkValue(marks[f.k], f.max),
    }));

  return {
    ...subject,
    ia1,
    ia2,
    otherComponents,
  };
}

export function semOptionLabel(subjects, semNum) {
  const sample = subjects.find((s) => Number(s.semester) === Number(semNum));
  const parts = [`Semester ${semNum}`];
  if (sample?.academicYearLabel) parts.push(sample.academicYearLabel);
  if (sample?.termType) parts.push(`${sample.termType === 'ODD' ? 'Odd' : 'Even'} term`);
  return parts.join(' · ');
}
