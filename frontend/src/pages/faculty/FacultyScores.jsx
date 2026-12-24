import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  loadFacultyScoreSheet,
  loadFacultyScoreSubjects,
  saveFacultyScoreDraft,
  submitFacultyScoreSheet,
} from '../../lib/facultyApi';
import { formatShortDateTime } from '../../lib/formatUtils';
import Button from '../../shared/Button';
import Icon from '../../shared/icons';
import PageHeader from '../../shared/PageHeader';
import SegmentedControl from '../../shared/SegmentedControl';
import '../hod/hod.css';
import './faculty.css';

const round1 = (value) => Math.round((Number(value) + Number.EPSILON) * 10) / 10;
const num = (v) => (v === undefined || v === null || v === '' || v === 'AB' ? 0 : parseFloat(v) || 0);
const isEntered = (v) => v !== undefined && v !== null && String(v).trim() !== '';
const isBad = (v, max) =>
  isEntered(v) && String(v).trim().toUpperCase() !== 'AB' &&
  (!Number.isFinite(parseFloat(v)) || parseFloat(v) < 0 || parseFloat(v) > max);
const good = (v, max) => (isBad(v, max) ? 0 : num(v));

function normalizeDraftComparable(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim().toUpperCase();
  if (s === '') return null;
  if (s === 'A') return 'AB';
  return s;
}

function shortPersonName(name = '') {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] || '';
  return `${parts[0]} ${parts[1][0]}.`;
}

function attMarksFromConfig(pct, slabs = []) {
  const n = Number(pct || 0);
  const sorted = [...slabs].sort((a, b) => Number(b[0]) - Number(a[0]));
  const match = sorted.find(([min]) => n >= Number(min));
  return match ? Number(match[1]) : 0;
}

function calcRowFromComponents(row, components = [], attPct = 0, ceMax = 50) {
  let sum = 0;
  let best = 0;
  let bestMax = 0;
  let am = 0;
  let suggestedAm = null;
  let attMax = 0;
  let totalInputs = 0;
  const pendingKeys = [];

  for (const comp of components) {
    const maxMarks = Number(comp.maxMarks ?? comp.max_marks ?? 0);
    const rule = comp.rule;
    const ruleConfig = comp.ruleConfig ?? comp.rule_config ?? {};

    if (rule === 'plain') {
      totalInputs += 1;
      if (!isEntered(row[comp.key])) pendingKeys.push(comp.key);
      sum += good(row[comp.key], maxMarks);
    } else if (rule === 'best_of') {
      const inputs = Array.isArray(ruleConfig.inputs) ? ruleConfig.inputs : [];
      for (const inp of inputs) {
        totalInputs += 1;
        if (!isEntered(row[inp.key])) pendingKeys.push(inp.key);
      }
      const scaleFrom = Number(ruleConfig.scaleFrom || inputs[0]?.max || maxMarks);
      const scaleTo = Number(ruleConfig.scaleTo || maxMarks);
      const rawBest = inputs.reduce(
        (maxVal, inp) => Math.max(maxVal, good(row[inp.key], Number(inp.max))),
        0
      );
      best = scaleFrom > 0 ? Math.min(maxMarks, round1((rawBest * scaleTo) / scaleFrom)) : 0;
      bestMax += maxMarks;
      sum += best;
    } else if (rule === 'attendance_slab') {
      totalInputs += 1;
      const slabs = Array.isArray(ruleConfig.slabs) ? ruleConfig.slabs : [];
      if (slabs.length > 0) {
        suggestedAm = Math.min(maxMarks, attMarksFromConfig(attPct, slabs));
      }
      const entered = row[comp.key];
      const hasVal = isEntered(entered);
      if (!hasVal) pendingKeys.push(comp.key);
      am = hasVal ? round1(good(entered, maxMarks)) : 0;
      attMax += maxMarks;
      sum += am;
    }
  }

  const rawTotal = round1(sum);
  const pendingCount = pendingKeys.length;
  return {
    best,
    bestMax: bestMax || 20,
    am,
    suggestedAm,
    attMax: attMax || 5,
    rawTotal,
    total: Math.min(Number(ceMax || rawTotal), rawTotal),
    totalInputs,
    pendingCount,
    pendingKeys,
    isComplete: pendingCount === 0,
  };
}

function formatFormulaParts(components = []) {
  return components
    .map((comp) => {
      const maxMarks = Number(comp.maxMarks ?? comp.max_marks ?? 0);
      const ruleConfig = comp.ruleConfig ?? comp.rule_config ?? {};
      if (comp.rule === 'best_of') {
        const inputs = Array.isArray(ruleConfig.inputs) ? ruleConfig.inputs : [];
        const inputMax = inputs[0]?.max || maxMarks;
        const names = inputs.map((i) => i.label).join(' / ');
        return Number(inputMax) !== maxMarks
          ? `Best of ${names} (${inputMax} → ${maxMarks})`
          : `Best of ${names} (${maxMarks})`;
      }
      return `${comp.label} (${maxMarks})`;
    })
    .join(' + ');
}

function downloadCsv(rows, filename) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const escape = (val) => {
    const str = String(val ?? '');
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const csv = [
    headers.map(escape).join(','),
    ...rows.map((r) => headers.map((h) => escape(r[h])).join(',')),
  ].join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function parseCsv(text) {
  const clean = text.replace(/^\uFEFF/, '').trim();
  const lines = clean.split(/\r?\n/);
  if (lines.length < 2) return [];
  const parseLine = (line) => {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };
  const headers = parseLine(lines[0]);
  return lines.slice(1).map((line) => {
    const vals = parseLine(line);
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] ?? '';
    });
    return obj;
  });
}

function scoreStatusBadge(status, readOnly = false) {
  if (readOnly) return { cls: 'is-neutral', label: 'Ended · Read-only' };
  switch (status) {
    case 'APPROVED':
      return { cls: 'is-safe', label: 'HOD Approved · Locked' };
    case 'SUBMITTED':
      return { cls: 'is-safe', label: 'Submitted · Pending HOD' };
    case 'RETURNED':
      return { cls: 'is-bad', label: 'Returned by HOD' };
    default:
      return { cls: 'is-info', label: 'Draft' };
  }
}

function SubjectCard({ subject, onOpen }) {
  const badge = scoreStatusBadge(subject.status, subject.readOnly);
  return (
    <button type="button" className="fac-sub-card" onClick={() => onOpen(subject.allocationId)}>
      <div className="fac-sub-card__top">
        <span className="fac-sub-code">{subject.code}</span>
        <span className={`hod-status ${badge.cls}`}>
          {badge.label}
          {subject.editCount > 0 ? ` · edited ×${subject.editCount}` : ''}
        </span>
      </div>
      <h2 className="fac-sub-title">{subject.name}</h2>
      <span className="fac-sub-meta">
        {subject.programCode} Sem {subject.semester} · Div {subject.divisionName}
        {subject.teachingGroupCode ? ` (${subject.teachingGroupCode})` : ''} · {subject.courseType} ·{' '}
        {subject.hasPractical ? 'Practical' : 'Theory'} · CE {subject.ceMax}/{subject.totalMarks}
      </span>
      {subject.status === 'RETURNED' && subject.returnReason ? (
        <span className="text-[12px] text-[var(--bad-fg)] block mt-1">
          HOD feedback: {subject.returnReason}
        </span>
      ) : null}
      <div className="fac-sub-foot">
        <span className="tabular-nums">
          {subject.studentCount} student{subject.studentCount === 1 ? '' : 's'}
        </span>
        <span>{subject.locked || subject.readOnly ? 'View marks →' : 'Open marks →'}</span>
      </div>
    </button>
  );
}

function termGroupLabel(subject) {
  const year = subject.termAcademicYearLabel ? `${subject.termAcademicYearLabel} · ` : '';
  return `${year}${subject.termLabel || 'Unassigned term'}`;
}

export default function FacultyScores() {
  const [listState, setListState] = useState({ status: 'loading', subjects: [], error: '' });
  const [searchParams, setSearchParams] = useSearchParams();
  const rawAllocParam = searchParams.get('allocation');
  const selectedId = rawAllocParam && /^\d+$/.test(rawAllocParam) ? Number(rawAllocParam) : null;
  const [sheetState, setSheetState] = useState({ status: 'idle', subject: null, students: [], error: '' });

  const [initialMarks, setInitialMarks] = useState({});
  const [draftMarks, setDraftMarks] = useState({});
  const [markMeta, setMarkMeta] = useState({});
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState(null);
  const [entryMode, setEntryMode] = useState('queue');
  const [queueDoneIds, setQueueDoneIds] = useState(() => new Set());
  const [slidingSid, setSlidingSid] = useState(null);
  const [studentQuery, setStudentQuery] = useState('');
  const firstInputRef = useRef(null);

  const fetchSubjects = useCallback(async () => {
    setListState((s) => ({ ...s, status: s.subjects.length ? s.status : 'loading', error: '' }));
    try {
      const data = await loadFacultyScoreSubjects();
      setListState({ status: 'ready', subjects: data.subjects || [], error: '' });
    } catch (err) {
      setListState({ status: 'error', subjects: [], error: err.message || 'Unable to load assigned subjects.' });
    }
  }, []);

  const hydrateSheet = useCallback((payload) => {
    setSheetState({
      status: 'ready',
      subject: payload.subject,
      students: payload.students || [],
      error: '',
    });
    const nextInit = {};
    const nextDraft = {};
    const nextMeta = {};
    for (const st of payload.students || []) {
      const copy = {};
      for (const [k, v] of Object.entries(st.marks || {})) {
        copy[k] = v === null || v === undefined ? '' : String(v);
      }
      nextInit[st.studentProfileId] = { ...copy };
      nextDraft[st.studentProfileId] = { ...copy };
      nextMeta[st.studentProfileId] = { ...(st.meta || {}) };
    }
    const comps = payload.subject?.components || [];
    const subjCeMax = Number(payload.subject?.ceMax || 50);
    const doneSet = new Set();
    for (const st of payload.students || []) {
      const copy = nextDraft[st.studentProfileId] || {};
      if (calcRowFromComponents(copy, comps, st.att, subjCeMax).isComplete) {
        doneSet.add(st.studentProfileId);
      }
    }
    setInitialMarks(nextInit);
    setDraftMarks(nextDraft);
    setMarkMeta(nextMeta);
    setQueueDoneIds(doneSet);
    setSlidingSid(null);
  }, []);

  const closeSubject = useCallback(() => {
    setBanner(null);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('allocation');
      return next;
    });
  }, [setSearchParams]);

  const loadSheet = useCallback(
    async (allocationId) => {
      setBanner(null);
      setStudentQuery('');
      setSlidingSid(null);
      setSheetState({ status: 'loading', subject: null, students: [], error: '' });
      try {
        const payload = await loadFacultyScoreSheet(allocationId);
        const loadedStudents = payload.students || [];
        const comps = payload.subject?.components || [];
        const subjCeMax = Number(payload.subject?.ceMax || 50);
        const hasPending = loadedStudents.some((st) => {
          const row = {};
          for (const [k, v] of Object.entries(st.marks || {})) {
            row[k] = v === null || v === undefined ? '' : String(v);
          }
          return !calcRowFromComponents(row, comps, st.att, subjCeMax).isComplete;
        });
        setEntryMode(!payload.subject?.locked && hasPending ? 'queue' : 'reedit');
        hydrateSheet(payload);
      } catch (err) {
        setSheetState({
          status: 'error',
          subject: null,
          students: [],
          error: err.message || 'Unable to load score sheet.',
        });
      }
    },
    [hydrateSheet]
  );

  const openSubject = useCallback(
    (allocationId) => {
      if (String(allocationId) === rawAllocParam) {
        loadSheet(allocationId);
        return;
      }
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set('allocation', String(allocationId));
        return next;
      });
    },
    [loadSheet, rawAllocParam, setSearchParams]
  );

  useEffect(() => {
    if (!selectedId) return undefined;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) loadSheet(selectedId);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedId, loadSheet]);

  useEffect(() => {
    if (entryMode === 'queue' && slidingSid && firstInputRef.current) {
      firstInputRef.current.focus();
      firstInputRef.current.select?.();
    }
  }, [entryMode, slidingSid]);

  useEffect(() => {
    Promise.resolve().then(() => {
      fetchSubjects();
    });
  }, [fetchSubjects]);

  const subject = sheetState.subject;
  const students = sheetState.students;
  const isSheetReadOnly = Boolean(subject?.readOnly);
  const approvalStatus = subject?.status || 'DRAFT';
  const isApproved = approvalStatus === 'APPROVED';
  const isSubmitted = approvalStatus === 'SUBMITTED';
  const isReturned = approvalStatus === 'RETURNED';
  const isLocked = Boolean(subject?.locked) || isApproved || isSubmitted || isSheetReadOnly;

  const components = useMemo(() => subject?.components || [], [subject]);
  const fields = useMemo(() => subject?.inputFields || [], [subject]);
  const nonAttendanceFields = useMemo(
    () => fields.filter((f) => f.rule !== 'attendance_slab'),
    [fields]
  );
  const attendanceField = useMemo(
    () => fields.find((f) => f.rule === 'attendance_slab') || null,
    [fields]
  );
  const ceMax = Number(subject?.ceMax || 50);

  const bestMeta = useMemo(() => {
    const comp = components.find((c) => c.rule === 'best_of');
    const att = components.find((c) => c.rule === 'attendance_slab');
    return {
      bestLabel: comp?.label || 'Internal Assessment',
      bestMax: Number(comp?.maxMarks ?? 20),
      attMax: Number(att?.maxMarks ?? 5),
    };
  }, [components]);

  const serverSummaryByKey = useMemo(() => {
    const map = new Map();
    for (const s of subject?.componentSummary || []) {
      map.set(s.key, s);
    }
    return map;
  }, [subject]);

  const liveSummaryByKey = useMemo(() => {
    const map = new Map();
    for (const f of fields) {
      let enteredCount = 0;
      for (const st of students) {
        if (isEntered((draftMarks[st.studentProfileId] || {})[f.k])) {
          enteredCount += 1;
        }
      }
      const totalCount = students.length;
      const pendingCount = Math.max(0, totalCount - enteredCount);
      const srv = serverSummaryByKey.get(f.k);
      map.set(f.k, {
        enteredCount,
        pendingCount,
        totalCount,
        status:
          totalCount > 0 && pendingCount === 0
            ? 'ENTERED'
            : enteredCount > 0
              ? 'PARTIAL'
              : 'PENDING',
        lastEditedBy: srv?.lastEditedBy || null,
        lastEditedAt: srv?.lastEditedAt || null,
      });
    }
    return map;
  }, [fields, students, draftMarks, serverSummaryByKey]);

  const stats = useMemo(() => {
    if (!students.length) {
      return {
        filled: 0,
        cells: 0,
        pendingCells: 0,
        partialStudents: 0,
        bad: 0,
        exceeded: 0,
        avg: 0,
        highest: 0,
        lowest: 0,
      };
    }
    let filled = 0;
    let bad = 0;
    let exceeded = 0;
    let partialStudents = 0;
    const totals = [];
    for (const st of students) {
      const row = draftMarks[st.studentProfileId] || {};
      for (const f of fields) {
        const v = row[f.k];
        if (isEntered(v)) filled += 1;
        if (isBad(v, f.max)) bad += 1;
      }
      const calc = calcRowFromComponents(row, components, st.att, ceMax);
      if (!calc.isComplete) partialStudents += 1;
      if (calc.rawTotal > ceMax) exceeded += 1;
      totals.push(calc.total);
    }
    const cells = students.length * fields.length;
    const sum = totals.reduce((a, b) => a + b, 0);
    return {
      filled,
      cells,
      pendingCells: cells - filled,
      partialStudents,
      bad,
      exceeded,
      avg: totals.length ? sum / totals.length : 0,
      highest: Math.max(...totals),
      lowest: Math.min(...totals),
    };
  }, [students, draftMarks, fields, components, ceMax]);

  const setCell = (studentProfileId, fieldKey, raw) => {
    if (isLocked) return;
    let v = raw.toUpperCase();
    if (v === 'A') v = 'AB';
    if (!(v === '' || v === 'AB' || /^\d{0,2}(\.\d?)?$/.test(v))) return;
    setDraftMarks((prev) => ({
      ...prev,
      [studentProfileId]: {
        ...(prev[studentProfileId] || {}),
        [fieldKey]: v,
      },
    }));
    // Keep students in Re-edit while editing/clearing a value; only pull back in queue mode.
    if (v === '' && entryMode === 'queue') {
      setQueueDoneIds((prev) => {
        if (!prev.has(studentProfileId)) return prev;
        const next = new Set(prev);
        next.delete(studentProfileId);
        return next;
      });
    }
  };

  const pendingStudents = useMemo(
    () => students.filter((st) => !queueDoneIds.has(st.studentProfileId)),
    [students, queueDoneIds]
  );

  const completedStudents = useMemo(
    () => students.filter((st) => queueDoneIds.has(st.studentProfileId)),
    [students, queueDoneIds]
  );

  const filteredReeditStudents = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    if (!q) return completedStudents;
    const exactSuffix = [];
    const rollMatches = [];
    const nameMatches = [];
    for (const st of completedStudents) {
      const roll = String(st.roll || '').toLowerCase();
      const name = String(st.name || '').toLowerCase();
      if (roll.endsWith(q)) {
        exactSuffix.push(st);
      } else if (roll.includes(q)) {
        rollMatches.push(st);
      } else if (name.includes(q)) {
        nameMatches.push(st);
      }
    }
    return [...exactSuffix, ...rollMatches, ...nameMatches];
  }, [completedStudents, studentQuery]);

  const activeQueueStudent = pendingStudents[0] || null;
  const upNextStudents = pendingStudents.slice(1, 5);
  const displayedStudents = useMemo(() => {
    if (entryMode === 'queue') {
      return activeQueueStudent ? [activeQueueStudent] : [];
    }
    return filteredReeditStudents;
  }, [entryMode, activeQueueStudent, filteredReeditStudents]);

  const canAdvanceRow = useCallback(
    (st) => {
      if (!st || isLocked) return false;
      const row = draftMarks[st.studentProfileId] || {};
      const c = calcRowFromComponents(row, components, st.att, ceMax);
      const hasBad = fields.some((f) => isBad(row[f.k], f.max));
      return c.isComplete && !hasBad && c.rawTotal <= ceMax;
    },
    [isLocked, draftMarks, components, ceMax, fields]
  );

  const commitQueueStudent = useCallback(
    (sid) => {
      const idx = pendingStudents.findIndex((s) => s.studentProfileId === sid);
      const nextSt = pendingStudents.find((s, i) => i > idx && s.studentProfileId !== sid) || null;
      setQueueDoneIds((prev) => {
        const next = new Set(prev);
        next.add(sid);
        return next;
      });
      setSlidingSid(nextSt ? nextSt.studentProfileId : null);
    },
    [pendingStudents]
  );

  // Partial saves send ONLY changed component keys so saving one component never overwrites another.
  const buildPartialEntriesPayload = () => {
    const entries = [];
    for (const st of students) {
      const sid = st.studentProfileId;
      const init = initialMarks[sid] || {};
      const cur = draftMarks[sid] || {};
      const changed = {};
      for (const f of fields) {
        const prevNorm = normalizeDraftComparable(init[f.k]);
        const nextNorm = normalizeDraftComparable(cur[f.k]);
        if (prevNorm !== nextNorm) {
          changed[f.k] = nextNorm;
        }
      }
      if (Object.keys(changed).length > 0) {
        entries.push({ studentProfileId: sid, marks: changed });
      }
    }
    return entries;
  };

  const validateBeforeSave = () => {
    if (stats.bad > 0) {
      setBanner({ tone: 'bad', text: 'Fix the marks highlighted in red before saving.' });
      return false;
    }
    if (stats.exceeded > 0) {
      setBanner({ tone: 'bad', text: `CE total cannot exceed ${ceMax}.` });
      return false;
    }
    return true;
  };

  const handleSaveDraft = async () => {
    if (!subject || isLocked || !validateBeforeSave()) return;
    setSaving(true);
    setBanner(null);
    try {
      const updated = await saveFacultyScoreDraft(subject.allocationId, {
        entries: buildPartialEntriesPayload(),
      });
      hydrateSheet(updated);
      fetchSubjects();
      setBanner({ tone: 'safe', text: "Draft saved. Submit to the HOD once every student's marks are entered." });
    } catch (err) {
      setBanner({ tone: 'bad', text: err.message || 'Unable to save draft.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async () => {
    if (!subject || isLocked || !validateBeforeSave()) return;
    if (stats.pendingCells > 0) {
      setBanner({
        tone: 'bad',
        text: `You can't submit yet — ${stats.partialStudents} student${stats.partialStudents === 1 ? '' : 's'} still ${stats.partialStudents === 1 ? 'has' : 'have'} missing marks (${stats.pendingCells} left). Enter every mark before submitting to the HOD.`,
      });
      return;
    }
    setSaving(true);
    setBanner(null);
    try {
      const updated = await submitFacultyScoreSheet(subject.allocationId, {
        entries: buildPartialEntriesPayload(),
      });
      hydrateSheet(updated);
      fetchSubjects();
      setBanner({
        tone: 'safe',
        text: 'Marks submitted for HOD verification and locked. Students will be notified after HOD approval.',
      });
    } catch (err) {
      setBanner({ tone: 'bad', text: err.message || 'Unable to submit marks.' });
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    if (!subject || !students.length) return;
    const rows = students.map((st) => {
      const row = draftMarks[st.studentProfileId] || {};
      const c = calcRowFromComponents(row, components, st.att, ceMax);
      const out = { Roll: st.roll, Name: st.name };
      nonAttendanceFields.forEach((f) => {
        out[f.label] = isEntered(row[f.k]) ? row[f.k] : 'Pending';
      });
      return {
        ...out,
        [`Best Internal (${bestMeta.bestMax})`]: c.best,
        'Attendance %': st.att,
        [attendanceField ? attendanceField.label : 'Attendance']:
          attendanceField && isEntered(row[attendanceField.k]) ? row[attendanceField.k] : 'Pending',
        [`CE Total (${ceMax})`]: c.isComplete ? c.total : `${c.total} (Partial)`,
      };
    });
    downloadCsv(rows, `${subject.code}_marks.csv`);
    setBanner({ tone: 'safe', text: `Exported ${subject.code}_marks.csv.` });
  };

  const handleImportCsv = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isLocked) return;
    try {
      const text = await file.text();
      const rows = parseCsv(text);
      if (!rows.length) {
        setBanner({ tone: 'bad', text: 'CSV file is empty or missing headers.' });
        return;
      }
      let matched = 0;
      const next = { ...draftMarks };
      rows.forEach((r) => {
        const st = students.find((s) => s.roll === String(r.Roll || '').trim());
        if (!st) return;
        const cur = { ...(next[st.studentProfileId] || {}) };
        fields.forEach((f) => {
          const rawCell = r[f.label];
          if (rawCell !== undefined && String(rawCell).trim() !== '' && String(rawCell).trim().toLowerCase() !== 'pending') {
            cur[f.k] = String(rawCell).trim().toUpperCase();
          }
        });
        next[st.studentProfileId] = cur;
        matched++;
      });
      setDraftMarks(next);
      setQueueDoneIds((prev) => {
        const updated = new Set(prev);
        for (const st of students) {
          const row = next[st.studentProfileId] || {};
          if (calcRowFromComponents(row, components, st.att, ceMax).isComplete) {
            updated.add(st.studentProfileId);
          }
        }
        return updated;
      });
      setBanner({ tone: 'safe', text: `Imported ${matched} of ${rows.length} rows into draft.` });
    } catch {
      setBanner({ tone: 'bad', text: 'Could not read CSV file.' });
    }
  };

  const activeSubjects = listState.subjects.filter((sub) => sub.termIsActive);
  const previousSubjects = listState.subjects.filter((sub) => !sub.termIsActive);
  const previousTermGroups = [];
  const previousSeen = new Map();
  for (const sub of previousSubjects) {
    const key = sub.termId == null ? 'none' : String(sub.termId);
    if (!previousSeen.has(key)) {
      const group = { key, label: termGroupLabel(sub), subjects: [] };
      previousSeen.set(key, group);
      previousTermGroups.push(group);
    }
    previousSeen.get(key).subjects.push(sub);
  }
  const activeTermDetail = activeSubjects[0]
    ? termGroupLabel(activeSubjects[0])
    : null;

  // View 1: Subject Cards Grid
  if (!selectedId) {
    if (listState.status === 'loading') {
      return (
        <div className="erp-page">
          <div className="erp-skel h-12 w-56" />
          <div className="erp-skel h-56 mt-6" />
        </div>
      );
    }

    if (listState.status === 'error') {
      return (
        <div className="erp-page">
          <div className="erp-card hod-state" role="alert">
            <h2 className="erp-card-title">Unable to load assigned subjects</h2>
            <p>{listState.error}</p>
            <button type="button" className="erp-btn erp-btn--primary" onClick={fetchSubjects}>
              Retry
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="erp-page hod-page">
        <PageHeader
          eyebrow="Faculty workspace"
          title="Internal Scores"
          description="Only subjects assigned to you are shown. Pattern and CE totals are set by the teaching scheme."
        />

        {listState.subjects.length === 0 ? (
          <section className="erp-card hod-state">
            <h2 className="erp-card-title">No subjects assigned yet</h2>
            <p>
              Ask your HOD to assign your classes under <strong>Assignments</strong> so they appear here for internal marks entry.
            </p>
          </section>
        ) : (
          <>
            {activeSubjects.length > 0 ? (
              <section className="fac-term-section" aria-labelledby="fac-active-term">
                <div className="fac-term-head">
                  <h2 id="fac-active-term" className="erp-section-title">
                    Active term
                  </h2>
                  <span className="fac-term-meta">{activeTermDetail}</span>
                </div>
                <div className="fac-sub-grid">
                  {activeSubjects.map((sub) => (
                    <SubjectCard key={sub.allocationId} subject={sub} onOpen={openSubject} />
                  ))}
                </div>
              </section>
            ) : null}

            {previousSubjects.length > 0 ? (
              <section className="fac-term-section" aria-labelledby="fac-previous-terms">
                <div className="fac-term-head">
                  <h2 id="fac-previous-terms" className="erp-section-title">
                    Previous terms
                  </h2>
                  <span className="fac-term-meta tabular-nums">
                    {previousSubjects.length} subject{previousSubjects.length === 1 ? '' : 's'}
                  </span>
                </div>
                {previousTermGroups.map((group) => (
                  <div className="fac-term-group" key={group.key}>
                    <div className="fac-term-head">
                      <h3 className="fac-term-title">{group.label}</h3>
                      <span className="fac-term-meta tabular-nums">
                        {group.subjects.length} subject{group.subjects.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="fac-sub-grid">
                      {group.subjects.map((sub) => (
                        <SubjectCard key={sub.allocationId} subject={sub} onOpen={openSubject} />
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            ) : null}
          </>
        )}
      </div>
    );
  }

  // View 2: Selected Subject Score Sheet
  if (sheetState.status === 'loading') {
    return (
      <div className="erp-page">
        <div className="erp-skel h-12 w-72" />
        <div className="erp-skel h-80 mt-6" />
      </div>
    );
  }

  if (sheetState.status === 'error' || !subject) {
    return (
      <div className="erp-page">
        <button type="button" className="fac-back-link" onClick={closeSubject}>
          <Icon name="arrowLeft" size={16} />
          <span>All subjects</span>
        </button>
        <div className="erp-card hod-state" role="alert">
          <h2 className="erp-card-title">Unable to load score sheet</h2>
          <p>{sheetState.error || 'Score sheet unavailable.'}</p>
          <button type="button" className="erp-btn erp-btn--primary" onClick={() => openSubject(selectedId)}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  const renderCompHeaderMeta = (field) => {
    const summary = liveSummaryByKey.get(field.k);
    if (!summary) return null;
    const toneClass =
      summary.status === 'ENTERED'
        ? 'is-safe'
        : summary.status === 'PARTIAL'
          ? 'is-warn'
          : 'is-pending';
    const label =
      summary.status === 'ENTERED'
        ? 'Entered'
        : summary.status === 'PARTIAL'
          ? `${summary.enteredCount}/${summary.totalCount}`
          : 'Pending';
    return (
      <div className="fac-col-meta">
        <span className={`fac-comp-chip ${toneClass}`}>{label}</span>
        {summary.lastEditedBy && (
          <span className="fac-col-editor" title={`Last edited by ${summary.lastEditedBy}`}>
            {shortPersonName(summary.lastEditedBy)}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="erp-page hod-page">
      <button
        type="button"
        className="fac-back-link"
        onClick={closeSubject}
      >
        <Icon name="arrowLeft" size={16} />
        <span>All subjects</span>
      </button>

      <PageHeader
        eyebrow="Faculty workspace"
        title={subject.name}
        description={
          <>
            <span className="hod-mono">{subject.code}</span> · {subject.programCode} Sem {subject.semester} · Div{' '}
            {subject.divisionName}
            {subject.teachingGroupCode ? ` (${subject.teachingGroupCode})` : ''} ·{' '}
            {subject.termType
              ? `${subject.termAcademicYearLabel || 'Academic year'} ${subject.termLabel}`
              : 'Term not set'}{' '}
            · {subject.hasPractical ? 'Practical' : 'Theory'} · {students.length} student
            {students.length === 1 ? '' : 's'}
          </>
        }
        actions={(() => {
          const badge = scoreStatusBadge(approvalStatus, isSheetReadOnly);
          return (
            <span className={`hod-status ${badge.cls}`}>
              {badge.label}
              {subject.editCount > 0 ? ` · edited ×${subject.editCount}` : ''}
            </span>
          );
        })()}
      />

      {isReturned && subject.returnReason ? (
        <div className="hod-banner is-bad" role="alert">
          <span>
            <strong>Returned by HOD{subject.reviewedByName ? ` (${subject.reviewedByName})` : ''}:</strong>{' '}
            {subject.returnReason}
          </span>
        </div>
      ) : isSubmitted && !isSheetReadOnly ? (
        <div className="hod-banner is-warn" role="status">
          <span>
            Submitted for HOD verification and locked. Faculty cannot self-reopen; only the HOD can return this record if corrections are required.
          </span>
        </div>
      ) : isApproved ? (
        <div className="hod-banner is-safe" role="status">
          <span>
            CE marks approved by HOD{subject.reviewedByName ? ` (${subject.reviewedByName})` : ''} and finalized. Student visibility and notifications are enabled.
          </span>
        </div>
      ) : null}

      {banner && (
        <div className={`hod-banner ${banner.tone === 'safe' ? 'is-safe' : 'is-bad'}`} role="status">
          <span>{banner.text}</span>
          <button type="button" className="erp-icon-btn" onClick={() => setBanner(null)} aria-label="Dismiss">
            <Icon name="close" size={14} />
          </button>
        </div>
      )}

      {/* Read-only Teaching & Examination Scheme Metadata */}
      <section className="erp-card hod-section">
        <div className="fac-config-bar">
          <div className="fac-config-group" aria-label="Subject examination scheme">
            <span className="fac-scheme-chip">{subject.courseType}</span>
            <span className="fac-scheme-chip">
              {subject.hasPractical ? 'Practical' : 'Theory'}
            </span>
            <span className="fac-scheme-chip tabular-nums">
              CE {subject.ceMax} + SEE {subject.seeMax} = {subject.totalMarks}
            </span>
            <span className="fac-scheme-chip tabular-nums">
              {subject.credits} credits ({subject.lectureHours}L + {subject.practicalHours}P hrs/wk)
            </span>
            <span className={`fac-scheme-chip ${stats.pendingCells === 0 ? 'is-accent' : ''}`}>
              {stats.pendingCells === 0 ? 'All marks entered' : `${stats.pendingCells} mark${stats.pendingCells === 1 ? '' : 's'} left to enter`}
            </span>
          </div>

          <div className="hod-row-actions">
            <button type="button" className="erp-btn erp-btn--secondary" onClick={handleExportCsv}>
              <Icon name="download" size={15} />
              <span>Export CSV</span>
            </button>
            <label className={`erp-btn erp-btn--secondary fac-file-label ${isLocked ? 'is-disabled' : ''}`}>
              <Icon name="upload" size={15} />
              <span>Import CSV</span>
              <input type="file" accept=".csv" hidden disabled={isLocked} onChange={handleImportCsv} />
            </label>
          </div>
        </div>

        <p className="fac-formula-note">
          CE ({ceMax}) = {formatFormulaParts(components)} = <strong>{ceMax}</strong>. Any faculty teaching this class may enter marks. Saving only updates the marks you changed.
        </p>
      </section>

      {/* 5-Cell Summary Strip */}
      <div className="erp-card fac-stats-strip">
        <div className="fac-stat-cell">
          <span>Entered</span>
          <strong className="tabular-nums">
            {stats.filled}/{stats.cells}
          </strong>
        </div>
        <div className="fac-stat-cell">
          <span>Average</span>
          <strong className="tabular-nums">{stats.avg.toFixed(1)}</strong>
        </div>
        <div className="fac-stat-cell">
          <span>Highest</span>
          <strong className="tabular-nums">{stats.highest}</strong>
        </div>
        <div className="fac-stat-cell">
          <span>Lowest</span>
          <strong className="tabular-nums">{stats.lowest}</strong>
        </div>
        <div className="fac-stat-cell">
          <span>Invalid</span>
          <strong className={`tabular-nums ${stats.bad ? 'is-bad' : ''}`}>{stats.bad}</strong>
        </div>
      </div>

      {/* Marks Grid */}
      {students.length === 0 ? (
        <section className="erp-card hod-state">
          <h2 className="erp-card-title">No students enrolled</h2>
          <p>No active students are assigned to this division/batch yet.</p>
        </section>
      ) : (
        <>
          <div className="fac-mode-bar">
            <SegmentedControl
              label="Score entry mode"
              value={entryMode}
              options={[
                { value: 'queue', label: `Marking queue (${pendingStudents.length})` },
                { value: 'reedit', label: `Re-edit (${completedStudents.length})` },
              ]}
              onChange={(nextMode) => {
                setEntryMode(nextMode);
                setSlidingSid(null);
              }}
            />

            {entryMode === 'reedit' ? (
              <label className="hod-search fac-student-search">
                <Icon name="search" size={16} />
                <input
                  type="search"
                  value={studentQuery}
                  onChange={(e) => setStudentQuery(e.target.value)}
                  placeholder="Search last 3 digits (e.g. 046), roll no, or name"
                  aria-label="Search students by last 3 digits of enrollment number, full roll, or name"
                />
                {studentQuery ? (
                  <button
                    type="button"
                    className="erp-btn erp-btn--ghost"
                    onClick={() => setStudentQuery('')}
                  >
                    Clear
                  </button>
                ) : null}
              </label>
            ) : (
              <div className="fac-queue-meta tabular-nums">
                <span>
                  {activeQueueStudent
                    ? `${students.length - pendingStudents.length + 1} of ${students.length} · ${pendingStudents.length} remaining`
                    : `${students.length} of ${students.length} complete`}
                </span>
              </div>
            )}
          </div>

          {entryMode === 'reedit' && studentQuery.trim() && completedStudents.length > 0 ? (
            <p className="fac-note" style={{ marginTop: 0 }}>
              Showing {filteredReeditStudents.length} of {completedStudents.length} completed student
              {completedStudents.length === 1 ? '' : 's'} matching &ldquo;{studentQuery.trim()}&rdquo;.
            </p>
          ) : null}

          {displayedStudents.length === 0 ? (
            entryMode === 'queue' ? (
              <section className="erp-card hod-state">
                <h2 className="erp-card-title">All students marked</h2>
                <p>
                  Every student in this class has all marks entered. Switch to{' '}
                  <strong>Re-edit</strong> to review or update any student&apos;s marks by name or last 3 digits.
                </p>
                <div className="fac-actions" style={{ justifyContent: 'center' }}>
                  <button
                    type="button"
                    className="erp-btn erp-btn--secondary"
                    onClick={() => setEntryMode('reedit')}
                  >
                    <span>Open Re-edit list ({completedStudents.length})</span>
                    <Icon name="arrowRight" size={16} />
                  </button>
                </div>
              </section>
            ) : completedStudents.length === 0 ? (
              <section className="erp-card hod-state">
                <h2 className="erp-card-title">No completed students yet</h2>
                <p>
                  Only students whose marks have been entered and completed appear here for re-editing. Complete students in the <strong>Marking queue</strong> first; they will stay here until you submit for HOD verification.
                </p>
                <div className="fac-actions" style={{ justifyContent: 'center' }}>
                  <button
                    type="button"
                    className="erp-btn erp-btn--secondary"
                    onClick={() => setEntryMode('queue')}
                  >
                    <span>Go to Marking queue ({pendingStudents.length})</span>
                    <Icon name="arrowRight" size={16} />
                  </button>
                </div>
              </section>
            ) : (
              <section className="erp-card hod-state">
                <h2 className="erp-card-title">No students match &ldquo;{studentQuery.trim()}&rdquo;</h2>
                <p>Try searching by the last 3 enrollment digits (for example 046), roll number, or student name.</p>
                <div className="fac-actions" style={{ justifyContent: 'center' }}>
                  <button type="button" className="erp-btn erp-btn--secondary" onClick={() => setStudentQuery('')}>
                    Clear search
                  </button>
                </div>
              </section>
            )
          ) : (
            <div className="fac-score-scroll">
              <table className="fac-score-table">
                <thead>
                  <tr>
                    <th className="is-sticky">Student</th>
                    {nonAttendanceFields.map((f) => (
                      <th key={f.k}>
                        {f.label}
                        <small>/{f.max}</small>
                        {renderCompHeaderMeta(f)}
                      </th>
                    ))}
                    <th className="is-calc num">
                      Best IA
                      <small>/{bestMeta.bestMax}</small>
                    </th>
                    <th>
                      {attendanceField?.label || 'Attendance'}
                      <small>Att % · /{attendanceField?.max ?? bestMeta.attMax}</small>
                      {attendanceField && renderCompHeaderMeta(attendanceField)}
                    </th>
                    <th className="is-calc num">
                      CE Total
                      <small>/{ceMax}</small>
                    </th>
                    {entryMode === 'queue' && !isLocked ? <th>Queue</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {displayedStudents.map((st, rowIdx) => {
                    const sid = st.studentProfileId;
                    const row = draftMarks[sid] || {};
                    const metaRow = markMeta[sid] || {};
                    const c = calcRowFromComponents(row, components, st.att, ceMax);
                    const attKey = attendanceField?.k || 'attendance';
                    const attMax = attendanceField?.max ?? bestMeta.attMax;
                    const attVal = row[attKey] ?? '';
                    const attHasVal = isEntered(attVal);
                    const attMeta = metaRow[attKey];
                    const showSuggested = !isLocked && !attHasVal && c.suggestedAm !== null && c.suggestedAm !== undefined;
                    const rowReadyForNext = entryMode === 'queue' && canAdvanceRow(st);
                    const isFirstQueueRow = entryMode === 'queue' && rowIdx === 0;

                    return (
                      <tr
                        key={sid}
                        className={entryMode === 'queue' && slidingSid === sid ? 'fac-row-slide-up' : undefined}
                        onBlur={(e) => {
                          if (entryMode !== 'queue' || isLocked) return;
                          if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget)) return;
                          if (e.relatedTarget?.closest?.('.fac-actions, .fac-mode-bar, .fac-toolbar')) return;
                          if (canAdvanceRow(st)) {
                            commitQueueStudent(sid);
                          }
                        }}
                      >
                        <td className="is-sticky">
                          <span className="fac-stu-roll">{st.roll}</span>
                          <span className="fac-stu-name">{st.name}</span>
                        </td>
                        {nonAttendanceFields.map((f, colIdx) => {
                          const val = row[f.k] ?? '';
                          const cellEntered = isEntered(val);
                          const cellMeta = metaRow[f.k];
                          return (
                            <td key={f.k}>
                              <div className="fac-cell-stack">
                                <input
                                  ref={isFirstQueueRow && colIdx === 0 ? firstInputRef : undefined}
                                  inputMode="decimal"
                                  disabled={isLocked}
                                  className={`fac-score-input ${isBad(val, f.max) ? 'is-bad' : ''} ${
                                    !cellEntered ? 'is-pending' : ''
                                  }`}
                                  value={val}
                                  placeholder="Pending"
                                  aria-label={`${st.name} ${f.label}`}
                                  onChange={(e) => setCell(sid, f.k, e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && rowReadyForNext) {
                                      e.preventDefault();
                                      commitQueueStudent(sid);
                                    }
                                  }}
                                />
                                <span
                                  className={`fac-cell-note ${cellEntered ? 'is-entered' : 'is-pending'}`}
                                  title={cellMeta?.updatedBy ? `Last edited by ${cellMeta.updatedBy}` : undefined}
                                >
                                  {!cellEntered
                                    ? 'Pending'
                                    : cellMeta?.updatedBy
                                      ? shortPersonName(cellMeta.updatedBy)
                                      : 'Entered'}
                                </span>
                              </div>
                            </td>
                          );
                        })}
                        <td className="is-calc num tabular-nums">{c.best}</td>
                        <td>
                          <div className="fac-att-cell">
                            <span className="fac-att-ref tabular-nums" title="Recorded class attendance">
                              {st.att}%
                            </span>
                            <div className="fac-cell-stack">
                              <input
                                inputMode="decimal"
                                disabled={isLocked}
                                className={`fac-score-input ${isBad(attVal, attMax) ? 'is-bad' : ''} ${
                                  !attHasVal ? 'is-pending' : ''
                                }`}
                                value={attVal}
                                placeholder="Pending"
                                aria-label={`${st.name} Attendance mark (out of ${attMax})`}
                                onChange={(e) => setCell(sid, attKey, e.target.value)}
                                onKeyDown={(e) => {
                                  if ((e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) && rowReadyForNext) {
                                    e.preventDefault();
                                    commitQueueStudent(sid);
                                  }
                                }}
                              />
                              <span
                                className={`fac-cell-note ${attHasVal ? 'is-entered' : 'is-pending'}`}
                                title={attMeta?.updatedBy ? `Last edited by ${attMeta.updatedBy}` : undefined}
                              >
                                {!attHasVal
                                  ? 'Pending'
                                  : attMeta?.updatedBy
                                    ? shortPersonName(attMeta.updatedBy)
                                    : 'Entered'}
                              </span>
                            </div>
                            {showSuggested && (
                              <button
                                type="button"
                                className="erp-btn erp-btn--ghost"
                                title="Apply suggested attendance mark"
                                onClick={() => setCell(sid, attKey, String(c.suggestedAm))}
                              >
                                Suggested: {c.suggestedAm}
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="is-calc is-total num tabular-nums">
                          <span>{c.total}</span>
                          {!c.isComplete ? (
                            <small className="fac-ce-partial" title={`${c.pendingCount} mark${c.pendingCount === 1 ? '' : 's'} left to enter`}>
                              Partial
                            </small>
                          ) : (
                            <small className="fac-ce-complete">Complete</small>
                          )}
                        </td>
                        {entryMode === 'queue' && !isLocked ? (
                          <td>
                            <button
                              type="button"
                              className="erp-btn erp-btn--secondary"
                              disabled={!rowReadyForNext}
                              title={
                                rowReadyForNext
                                  ? 'Confirm student and slide up next pending student'
                                  : 'Enter all marks for this student to continue'
                              }
                              onClick={() => commitQueueStudent(sid)}
                            >
                              <span>{pendingStudents.length > 1 ? 'Mark & Next' : 'Finish'}</span>
                              <Icon name="arrowRight" size={14} />
                            </button>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {entryMode === 'queue' && upNextStudents.length > 0 ? (
            <div className="fac-queue-preview" aria-label="Upcoming students in queue">
              <div className="fac-queue-preview__list">
                <span>Up next ({pendingStudents.length - 1} waiting):</span>
                {upNextStudents.map((nextSt) => (
                  <span key={nextSt.studentProfileId} className="fac-queue-pill tabular-nums">
                    <strong>{nextSt.roll}</strong>
                    <span>{nextSt.name}</span>
                  </span>
                ))}
                {pendingStudents.length - 1 > upNextStudents.length ? (
                  <span className="fac-term-meta tabular-nums">
                    +{pendingStudents.length - 1 - upNextStudents.length} more
                  </span>
                ) : null}
              </div>
              <button type="button" className="erp-btn erp-btn--secondary" onClick={() => setEntryMode('reedit')}>
                Open Re-edit ({completedStudents.length})
              </button>
            </div>
          ) : null}
        </>
      )}

      <p className="hod-subtext">
        Type marks or import from CSV. <strong>0</strong> counts as zero; blank boxes stay <strong>Pending</strong>. Best of IA-1 / IA-2 is calculated automatically. Enter attendance marks (0–{bestMeta.attMax}) next to each student&apos;s attendance %. You can submit to the HOD once every student&apos;s marks are entered.
      </p>

      {stats.pendingCells > 0 && !isLocked && (
        <div className="hod-banner is-warn" role="status">
          <span>
            {stats.partialStudents} student{stats.partialStudents === 1 ? '' : 's'} still {stats.partialStudents === 1 ? 'has' : 'have'} missing marks ({stats.pendingCells} mark{stats.pendingCells === 1 ? '' : 's'} left to enter). Please finish entering all marks before submitting to the HOD.
          </span>
        </div>
      )}

      <div className="fac-sticky-bar">
        <span className="fac-sticky-bar__meta tabular-nums">
          {isSheetReadOnly
            ? 'Read-only historical record'
            : isApproved
              ? 'Approved by HOD · Locked'
              : isSubmitted
                ? 'Awaiting HOD verification'
                : stats.pendingCells > 0
                  ? `${stats.pendingCells} pending mark${stats.pendingCells === 1 ? '' : 's'} remaining before submission`
                  : 'All marks entered — ready to submit for verification'}
        </span>
        <div className="hod-form-actions">
          {isSheetReadOnly ? (
            <span className="text-[13px] text-[var(--ink-muted)]">
              This class assignment has ended. Historical marks remain visible as read-only.
            </span>
          ) : isApproved ? (
            <span className="text-[13px] text-[var(--safe-fg)] font-medium">
              Approved by HOD · Locked for student record integrity.
            </span>
          ) : isSubmitted ? (
            <span className="text-[13px] text-[var(--ink-muted)]">
              Ask your HOD to return this record if changes are needed.
            </span>
          ) : (
            <>
              <Button type="button" variant="secondary" loading={saving} loadingLabel="Saving..." onClick={handleSaveDraft}>
                Save Draft
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={saving || stats.pendingCells > 0}
                title={stats.pendingCells > 0 ? 'Finish entering marks for all students before submitting' : undefined}
                onClick={handleSubmit}
              >
                {isReturned ? 'Resubmit for Verification' : 'Submit for Verification'}
              </Button>
            </>
          )}
        </div>
      </div>

      {Array.isArray(subject.reviews) && subject.reviews.length > 0 ? (
        <section className="erp-card grid gap-2 mt-4" aria-label="Verification review history">
          <h2 className="erp-card-title m-0">Verification History</h2>
          <div className="grid gap-2">
            {subject.reviews.map((rv) => (
              <div
                key={rv.id}
                className="flex flex-wrap items-center justify-between gap-2 text-[13px] border-t border-[var(--line)] pt-2 first:border-t-0 first:pt-0"
              >
                <div>
                  <strong>{rv.action}</strong> ({rv.fromStatus} → {rv.toStatus}) by{' '}
                  <strong>{rv.actorName}</strong>
                  {rv.reason ? <div className="text-[var(--bad-fg)] mt-0.5">Reason: {rv.reason}</div> : null}
                </div>
                <span className="erp-date-cell hod-mono text-[var(--ink-muted)]">
                  {formatShortDateTime(rv.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
