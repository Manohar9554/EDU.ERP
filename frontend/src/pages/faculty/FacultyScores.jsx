import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  loadFacultyScoreSheet,
  loadFacultyScoreSubjects,
  reopenFacultyScoreSheet,
  saveAndNotifyFacultyScores,
  saveFacultyScoreDraft,
  submitFacultyScoreSheet,
} from '../../lib/facultyApi';
import Icon from '../../shared/icons';
import PageHeader from '../../shared/PageHeader';
import SegmentedControl from '../../shared/SegmentedControl';
import '../hod/hod.css';
import './faculty.css';

const SLABS = [
  [90, 5],
  [80, 4],
  [75, 3],
  [65, 2],
  [50, 1],
  [0, 0],
];

const TYPE_OPTIONS = [
  { value: 'theory', label: 'Theory' },
  { value: 'practical', label: 'Practical' },
];

const TOTAL_OPTIONS = [
  { value: '100', label: '100 marks' },
  { value: '50', label: '50 marks' },
];

function attMarks(pct) {
  const n = Number(pct || 0);
  return (SLABS.find(([min]) => n >= min) || [0, 0])[1];
}

function fieldsFor(type, total) {
  const f = [
    { k: 'assignment', label: 'Assignment', max: 5 },
    { k: 'viva', label: 'Viva', max: 5 },
  ];
  if (type === 'practical') {
    f.push({ k: 'journal', label: 'Journal', max: 5 });
    f.push({ k: 'practical', label: 'Practical', max: 10 });
  }
  if (type === 'theory' && Number(total) === 100) {
    f.push({ k: 'mcq', label: 'MCQ', max: 10 });
  }
  f.push({ k: 'int1', label: 'Internal 1', max: 20 });
  f.push({ k: 'int2', label: 'Internal 2', max: 20 });
  return f;
}

const num = (v) => (v === undefined || v === '' || v === 'AB' ? 0 : parseFloat(v) || 0);
const isBad = (v, max) => v !== undefined && v !== '' && v !== 'AB' && parseFloat(v) > max;
const good = (v, max) => (isBad(v, max) ? 0 : num(v));

function calcRow(row, fields, attPct) {
  const plain = fields.filter((f) => !f.k.startsWith('int')).reduce((a, f) => a + good(row[f.k], f.max), 0);
  const best = Math.max(good(row.int1, 20), good(row.int2, 20));
  const am = attMarks(attPct);
  return { best, am, total: Math.round((plain + best + am) * 10) / 10 };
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

export default function FacultyScores() {
  const [listState, setListState] = useState({ status: 'loading', subjects: [], error: '' });
  const [selectedId, setSelectedId] = useState(null);
  const [sheetState, setSheetState] = useState({ status: 'idle', subject: null, students: [], error: '' });

  const [subjectType, setSubjectType] = useState('theory');
  const [subjectTotal, setSubjectTotal] = useState(100);
  const [draftMarks, setDraftMarks] = useState({});
  const [confirmBlankSubmit, setConfirmBlankSubmit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState(null);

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
    setSubjectType(payload.subject.type || 'theory');
    setSubjectTotal(Number(payload.subject.total || 100));
    const nextMarks = {};
    for (const st of payload.students || []) {
      nextMarks[st.studentProfileId] = { ...(st.marks || {}) };
    }
    setDraftMarks(nextMarks);
    setConfirmBlankSubmit(false);
  }, []);

  const openSubject = useCallback(
    async (allocationId) => {
      setSelectedId(allocationId);
      setBanner(null);
      setConfirmBlankSubmit(false);
      setSheetState({ status: 'loading', subject: null, students: [], error: '' });
      try {
        const payload = await loadFacultyScoreSheet(allocationId);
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

  useEffect(() => {
    Promise.resolve().then(() => {
      fetchSubjects();
    });
  }, [fetchSubjects]);

  const subject = sheetState.subject;
  const students = sheetState.students;
  const isLocked = Boolean(subject?.locked);

  const effectiveTotal = subjectType === 'theory' ? subjectTotal : 100;
  const fields = useMemo(() => fieldsFor(subjectType, effectiveTotal), [subjectType, effectiveTotal]);
  const internalMax = useMemo(
    () => fields.filter((f) => !f.k.startsWith('int')).reduce((a, f) => a + f.max, 0) + 20 + 5,
    [fields]
  );

  const stats = useMemo(() => {
    if (!students.length) {
      return { filled: 0, cells: 0, blanks: 0, bad: 0, avg: 0, highest: 0, lowest: 0 };
    }
    let filled = 0;
    let bad = 0;
    const totals = students.map((st) => {
      const row = draftMarks[st.studentProfileId] || {};
      fields.forEach((f) => {
        const v = row[f.k];
        if (v !== undefined && v !== '') filled++;
        if (isBad(v, f.max)) bad++;
      });
      return calcRow(row, fields, st.att).total;
    });
    const cells = students.length * fields.length;
    const sum = totals.reduce((a, b) => a + b, 0);
    return {
      filled,
      cells,
      blanks: cells - filled,
      bad,
      avg: totals.length ? sum / totals.length : 0,
      highest: totals.length ? Math.max(...totals) : 0,
      lowest: totals.length ? Math.min(...totals) : 0,
    };
  }, [students, draftMarks, fields]);

  const setCell = (studentProfileId, fieldKey, raw) => {
    if (isLocked) return;
    let v = raw.toUpperCase();
    if (v === 'A') v = 'AB';
    if (!(v === '' || v === 'AB' || /^\d{0,2}(\.\d?)?$/.test(v))) return;
    setConfirmBlankSubmit(false);
    setDraftMarks((prev) => ({
      ...prev,
      [studentProfileId]: {
        ...(prev[studentProfileId] || {}),
        [fieldKey]: v,
      },
    }));
  };

  const buildEntriesPayload = () =>
    students.map((st) => ({
      studentProfileId: st.studentProfileId,
      marks: draftMarks[st.studentProfileId] || {},
    }));

  const handleSaveDraft = async () => {
    if (!subject || isLocked) return;
    setSaving(true);
    setBanner(null);
    try {
      const updated = await saveFacultyScoreDraft(subject.allocationId, {
        type: subjectType,
        total: effectiveTotal,
        entries: buildEntriesPayload(),
      });
      hydrateSheet(updated);
      fetchSubjects();
      setBanner({ tone: 'safe', text: 'Draft saved silently (students not notified yet).' });
    } catch (err) {
      setBanner({ tone: 'bad', text: err.message || 'Unable to save draft.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAndNotify = async () => {
    if (!subject || isLocked) return;
    if (stats.bad > 0) {
      setBanner({ tone: 'bad', text: 'Fix the invalid red cells before notifying students.' });
      return;
    }
    setSaving(true);
    setBanner(null);
    try {
      const updated = await saveAndNotifyFacultyScores(subject.allocationId, {
        type: subjectType,
        total: effectiveTotal,
        entries: buildEntriesPayload(),
      });
      hydrateSheet(updated);
      fetchSubjects();
      const count = updated.notifiedCount || 0;
      setBanner({
        tone: 'safe',
        text: count > 0 ? `Saved and notified ${count} student(s) about updated marks.` : 'Saved draft (no new mark changes to notify).',
      });
    } catch (err) {
      setBanner({ tone: 'bad', text: err.message || 'Unable to save and notify.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async () => {
    if (!subject || isLocked) return;
    if (stats.bad > 0) {
      setBanner({ tone: 'bad', text: 'Fix the invalid red cells first.' });
      return;
    }
    if (stats.blanks > 0 && !confirmBlankSubmit) {
      setConfirmBlankSubmit(true);
      return;
    }
    setSaving(true);
    setBanner(null);
    try {
      const updated = await submitFacultyScoreSheet(subject.allocationId, {
        type: subjectType,
        total: effectiveTotal,
        entries: buildEntriesPayload(),
      });
      hydrateSheet(updated);
      fetchSubjects();
      const count = updated.notifiedCount || 0;
      setBanner({
        tone: 'safe',
        text:
          count > 0
            ? `Marks submitted, locked, and ${count} student(s) notified.`
            : 'Marks submitted and locked.',
      });
    } catch (err) {
      setBanner({ tone: 'bad', text: err.message || 'Unable to submit marks.' });
    } finally {
      setSaving(false);
    }
  };

  const handleReopen = async () => {
    if (!subject || !isLocked) return;
    setSaving(true);
    setBanner(null);
    try {
      const updated = await reopenFacultyScoreSheet(subject.allocationId);
      hydrateSheet(updated);
      fetchSubjects();
      setBanner({ tone: 'safe', text: 'Editing enabled. Submit again after changes.' });
    } catch (err) {
      setBanner({ tone: 'bad', text: err.message || 'Unable to reopen marks.' });
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    if (!subject || !students.length) return;
    const rows = students.map((st) => {
      const row = draftMarks[st.studentProfileId] || {};
      const c = calcRow(row, fields, st.att);
      const out = { Roll: st.roll, Name: st.name };
      fields.forEach((f) => {
        out[f.label] = row[f.k] ?? '';
      });
      return {
        ...out,
        'Best Internal (20)': c.best,
        'Attendance %': st.att,
        'Attendance Marks (5)': c.am,
        [`Internal Total (${internalMax})`]: c.total,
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
          if (r[f.label] !== undefined && r[f.label] !== '') {
            cur[f.k] = String(r[f.label]).trim().toUpperCase();
          }
        });
        next[st.studentProfileId] = cur;
        matched++;
      });
      setDraftMarks(next);
      setConfirmBlankSubmit(false);
      setBanner({ tone: 'safe', text: `Imported ${matched} of ${rows.length} rows into draft.` });
    } catch {
      setBanner({ tone: 'bad', text: 'Could not read CSV file.' });
    }
  };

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
            <button type="button" className="hod-btn hod-btn--primary" onClick={fetchSubjects}>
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
          description="Only subjects assigned to you are shown. Select a subject to enter internal marks."
        />

        {listState.subjects.length === 0 ? (
          <section className="erp-card hod-state">
            <h2 className="erp-card-title">No subjects assigned yet</h2>
            <p>
              Ask your HOD to assign your classes under <strong>Assignments</strong> so they appear here for internal marks entry.
            </p>
          </section>
        ) : (
          <div className="fac-sub-grid">
            {listState.subjects.map((sub) => (
              <button
                key={sub.allocationId}
                type="button"
                className="fac-sub-card"
                onClick={() => openSubject(sub.allocationId)}
              >
                <div className="fac-sub-card__top">
                  <span className="fac-sub-code">{sub.code}</span>
                  <span className={`hod-status ${sub.locked ? 'is-safe' : 'is-warn'}`}>
                    {sub.locked ? 'Submitted' : 'Draft'}
                    {sub.editCount > 0 ? ` · edited ×${sub.editCount}` : ''}
                  </span>
                </div>
                <h2 className="fac-sub-title">{sub.name}</h2>
                <span className="fac-sub-meta">
                  {sub.programCode} Sem {sub.semester} · Div {sub.divisionName}
                  {sub.teachingGroupCode ? ` (${sub.teachingGroupCode})` : ''} ·{' '}
                  {sub.type === 'theory' ? 'Theory' : 'Practical'}
                </span>
                <div className="fac-sub-foot">
                  <span className="tabular-nums">
                    {sub.studentCount} student{sub.studentCount === 1 ? '' : 's'}
                  </span>
                  <span>Open marks →</span>
                </div>
              </button>
            ))}
          </div>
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
        <button type="button" className="fac-back-link" onClick={() => setSelectedId(null)}>
          <Icon name="arrowLeft" size={16} />
          <span>All subjects</span>
        </button>
        <div className="erp-card hod-state" role="alert">
          <h2 className="erp-card-title">Unable to load score sheet</h2>
          <p>{sheetState.error || 'Score sheet unavailable.'}</p>
          <button type="button" className="hod-btn hod-btn--primary" onClick={() => openSubject(selectedId)}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="erp-page hod-page">
      <button
        type="button"
        className="fac-back-link"
        onClick={() => {
          setSelectedId(null);
          setBanner(null);
          setConfirmBlankSubmit(false);
        }}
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
            {subjectType === 'theory' ? 'Theory' : 'Practical'} · {students.length} student
            {students.length === 1 ? '' : 's'}
          </>
        }
        actions={
          <span className={`hod-status ${isLocked ? 'is-safe' : 'is-warn'}`}>
            {isLocked ? 'Submitted' : 'Draft'}
            {subject.editCount > 0 ? ` · edited ×${subject.editCount}` : ''}
          </span>
        }
      />

      {banner && (
        <div className={`hod-banner ${banner.tone === 'safe' ? 'is-safe' : 'is-bad'}`} role="status">
          <span>{banner.text}</span>
          <button type="button" className="hod-icon-btn" onClick={() => setBanner(null)} aria-label="Dismiss">
            <Icon name="close" size={14} />
          </button>
        </div>
      )}

      {/* Subject Type & Total Marks Configuration */}
      <section className="erp-card hod-section">
        <div className="fac-config-bar">
          <div className="fac-config-group">
            <span className="hod-subtext">Subject pattern:</span>
            <SegmentedControl
              label="Subject type"
              value={subjectType}
              options={TYPE_OPTIONS}
              onChange={(val) => {
                if (!isLocked) {
                  setSubjectType(val);
                  setConfirmBlankSubmit(false);
                }
              }}
            />

            {subjectType === 'theory' && (
              <>
                <span className="hod-subtext">Subject total:</span>
                <SegmentedControl
                  label="Subject total"
                  value={String(subjectTotal)}
                  options={TOTAL_OPTIONS}
                  onChange={(val) => {
                    if (!isLocked) {
                      setSubjectTotal(Number(val));
                      setConfirmBlankSubmit(false);
                    }
                  }}
                />
                <span className="hod-subtext">
                  {subjectTotal === 100 ? 'MCQ (10) included' : 'No MCQ for 50-mark subjects'}
                </span>
              </>
            )}
          </div>

          <div className="hod-row-actions">
            <button type="button" className="hod-btn hod-btn--ghost" onClick={handleExportCsv}>
              <Icon name="download" size={15} />
              <span>Export CSV</span>
            </button>
            <label className={`hod-btn hod-btn--ghost fac-file-label ${isLocked ? 'is-disabled' : ''}`}>
              <Icon name="upload" size={15} />
              <span>Import CSV</span>
              <input type="file" accept=".csv" hidden disabled={isLocked} onChange={handleImportCsv} />
            </label>
          </div>
        </div>

        <p className="fac-formula-note">
          Internal = other components + best of Internal 1 / 2 (20) + attendance (5) = <strong>{internalMax}</strong>.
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
        <div className="fac-score-scroll">
          <table className="fac-score-table">
            <thead>
              <tr>
                <th className="is-sticky">Student</th>
                {fields.map((f) => (
                  <th key={f.k}>
                    {f.label}
                    <small>/{f.max}</small>
                  </th>
                ))}
                <th className="is-calc">
                  Best IT
                  <small>/20</small>
                </th>
                <th className="is-calc">
                  Att %<small>→ /5</small>
                </th>
                <th className="is-calc">
                  Internal
                  <small>/{internalMax}</small>
                </th>
              </tr>
            </thead>
            <tbody>
              {students.map((st) => {
                const row = draftMarks[st.studentProfileId] || {};
                const c = calcRow(row, fields, st.att);
                return (
                  <tr key={st.studentProfileId}>
                    <td className="is-sticky">
                      <span className="fac-stu-roll">{st.roll}</span>
                      <span className="fac-stu-name">{st.name}</span>
                    </td>
                    {fields.map((f) => (
                      <td key={f.k}>
                        <input
                          inputMode="decimal"
                          disabled={isLocked}
                          className={`fac-score-input ${isBad(row[f.k], f.max) ? 'is-bad' : ''}`}
                          value={row[f.k] ?? ''}
                          placeholder="–"
                          aria-label={`${st.name} ${f.label}`}
                          onChange={(e) => setCell(st.studentProfileId, f.k, e.target.value)}
                        />
                      </td>
                    ))}
                    <td className="is-calc tabular-nums">{c.best}</td>
                    <td className="is-calc tabular-nums">
                      {st.att}% <small>→ {c.am}</small>
                    </td>
                    <td className="is-calc is-total tabular-nums">{c.total}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="hod-subtext">
        Type marks or import from CSV. <strong>AB</strong> = absent (0). Best of the two internals is picked automatically. Attendance marks come from recorded class attendance. External marks are entered by the exam section.
      </p>

      {confirmBlankSubmit && !isLocked && (
        <div className="hod-banner is-warn" role="alert">
          <span>{stats.blanks} blank cell(s) will count as 0. Submit anyway?</span>
        </div>
      )}

      <div className="hod-form-actions">
        {isLocked ? (
          <button type="button" className="hod-btn hod-btn--primary" disabled={saving} onClick={handleReopen}>
            {saving ? 'Reopening…' : 'Edit marks again'}
          </button>
        ) : (
          <>
            <button type="button" className="hod-btn hod-btn--ghost" disabled={saving} onClick={handleSaveDraft}>
              {saving ? 'Saving…' : 'Save Draft'}
            </button>
            <button type="button" className="hod-btn hod-btn--ghost" disabled={saving} onClick={handleSaveAndNotify}>
              <Icon name="bell" size={15} />
              <span>Save &amp; Notify</span>
            </button>
            <button type="button" className="hod-btn hod-btn--primary" disabled={saving} onClick={handleSubmit}>
              {confirmBlankSubmit ? 'Yes, submit' : 'Submit'}
            </button>
            {confirmBlankSubmit && (
              <button
                type="button"
                className="hod-btn hod-btn--ghost"
                disabled={saving}
                onClick={() => setConfirmBlankSubmit(false)}
              >
                Cancel
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
