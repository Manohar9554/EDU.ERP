import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CustomSelect from '../../shared/CustomSelect';
import Icon from '../../shared/icons';
import { formatShortDate } from '../../lib/formatUtils';
import { loadStudentInternalMarks } from '../../lib/studentApi';

const ASSESSMENT_OPTIONS = [
  { value: 'overall', label: 'Overall (Best of IA-1 / IA-2)' },
  { value: 'ia1', label: 'Internal Assessment 1 (IA-1)' },
  { value: 'ia2', label: 'Internal Assessment 2 (IA-2)' },
];

const SORT_OPTIONS = [
  { key: 'default', label: 'Default order' },
  { key: 'high', label: 'Highest first' },
  { key: 'low', label: 'Lowest first' },
];

const RING_RADIUS = 56;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function round1(value) {
  return Math.round((Number(value) + Number.EPSILON) * 10) / 10;
}

function fmtScore(value) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  const rounded = round1(value);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function band(pct) {
  if (pct >= 90) return { key: 'safe', color: 'var(--safe-fg)', label: 'Excellent' };
  if (pct >= 75) return { key: 'info', color: 'var(--info-fg)', label: 'Good' };
  if (pct >= 60) return { key: 'warn', color: 'var(--warn-fg)', label: 'Satisfactory' };
  return { key: 'bad', color: 'var(--bad-fg)', label: 'Needs attention' };
}

function parseMarkValue(raw, maxMarks) {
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

function normalizeSubject(subject) {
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

function resolveAssessmentEntry(subject, assessmentKey) {
  const { ia1, ia2 } = subject;

  if (assessmentKey === 'ia1') {
    if (!ia1 || !ia1.entered) return null;
    return {
      score: ia1.score,
      outOf: ia1.max,
      pct: ia1.max > 0 ? Math.round((ia1.score / ia1.max) * 100) : 0,
      absent: ia1.absent,
      winner: ia1.label,
      winnerKey: 'ia1',
      tests: [ia1],
    };
  }

  if (assessmentKey === 'ia2') {
    if (!ia2 || !ia2.entered) return null;
    return {
      score: ia2.score,
      outOf: ia2.max,
      pct: ia2.max > 0 ? Math.round((ia2.score / ia2.max) * 100) : 0,
      absent: ia2.absent,
      winner: ia2.label,
      winnerKey: 'ia2',
      tests: [ia2],
    };
  }

  // Overall strictly uses the better of IA-1 and IA-2 per subject — never their sum.
  const enteredTests = [ia1, ia2].filter((t) => t && t.entered);
  if (enteredTests.length === 0) return null;

  let chosen = enteredTests[0];
  let winner = chosen.label;
  let winnerKey = chosen.roleKey;

  if (ia1?.entered && ia2?.entered) {
    const r1 = ia1.max > 0 ? ia1.score / ia1.max : ia1.score;
    const r2 = ia2.max > 0 ? ia2.score / ia2.max : ia2.score;
    if (r2 > r1) {
      chosen = ia2;
      winner = ia2.label;
      winnerKey = 'ia2';
    } else if (Math.abs(r2 - r1) < 0.0001) {
      chosen = ia1;
      winner = 'Tie';
      winnerKey = 'tie';
    } else {
      chosen = ia1;
      winner = ia1.label;
      winnerKey = 'ia1';
    }
  }

  return {
    score: chosen.score,
    outOf: chosen.max,
    pct: chosen.max > 0 ? Math.round((chosen.score / chosen.max) * 100) : 0,
    absent: chosen.absent,
    winner,
    winnerKey,
    tests: [ia1, ia2].filter(Boolean),
  };
}

function semOptionLabel(subjects, semNum) {
  const sample = subjects.find((s) => Number(s.semester) === Number(semNum));
  const parts = [`Semester ${semNum}`];
  if (sample?.academicYearLabel) parts.push(sample.academicYearLabel);
  if (sample?.termType) parts.push(`${sample.termType === 'ODD' ? 'Odd' : 'Even'} term`);
  return parts.join(' · ');
}

function EmptyState({ title, body }) {
  return (
    <div className="result-card erp-card result-state">
      <h3>{title}</h3>
      <p>{body}</p>
    </div>
  );
}

function Skeleton() {
  return (
    <div aria-busy="true" aria-label="Loading internal assessment marks" className="grid gap-6">
      <div className="erp-skel h-40" />
      <div className="erp-skel h-56" />
      <div className="erp-skel h-44" />
    </div>
  );
}

export default function InternalAssessmentTab({ loadMarks = loadStudentInternalMarks }) {
  const [state, setState] = useState({ status: 'loading', subjects: [], error: '' });
  const [selectedSem, setSelectedSem] = useState(null);
  const [assessment, setAssessment] = useState('overall');
  const [course, setCourse] = useState('all');
  const [sortBy, setSortBy] = useState('default');
  const [openCodes, setOpenCodes] = useState(() => new Set());
  const detailsRefs = useRef(new Map());

  const fetchMarks = useCallback(async () => {
    setState((prev) => ({ ...prev, status: 'loading', error: '' }));
    try {
      const payload = await loadMarks();
      const normalized = (payload?.subjects || []).map(normalizeSubject);
      setState({ status: 'ready', subjects: normalized, error: '' });
      if (normalized.length > 0) {
        const maxSem = Math.max(...normalized.map((s) => Number(s.semester) || 0));
        setSelectedSem((prev) => {
          if (prev != null && normalized.some((s) => Number(s.semester) === Number(prev))) {
            return prev;
          }
          return maxSem || null;
        });
      } else {
        setSelectedSem(null);
      }
    } catch (err) {
      setState({
        status: 'error',
        subjects: [],
        error: err?.message || 'Unable to load internal assessment marks.',
      });
    }
  }, [loadMarks]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) fetchMarks();
    });
    return () => {
      cancelled = true;
    };
  }, [fetchMarks]);

  const semesterOptions = useMemo(() => {
    const unique = [...new Set(state.subjects.map((s) => Number(s.semester)).filter(Boolean))].sort(
      (a, b) => b - a
    );
    return unique.map((sem) => ({
      value: sem,
      label: semOptionLabel(state.subjects, sem),
    }));
  }, [state.subjects]);

  const semesterSubjects = useMemo(() => {
    if (selectedSem == null) return [];
    return state.subjects.filter((s) => Number(s.semester) === Number(selectedSem));
  }, [state.subjects, selectedSem]);

  const entriesForAssessment = useMemo(() => {
    return semesterSubjects
      .map((subject) => {
        const entry = resolveAssessmentEntry(subject, assessment);
        if (!entry) return null;
        return { subject, ...entry };
      })
      .filter(Boolean);
  }, [semesterSubjects, assessment]);

  const effectiveCourse = useMemo(() => {
    if (course === 'all') return 'all';
    return entriesForAssessment.some((item) => item.subject.subjectCode === course)
      ? course
      : 'all';
  }, [course, entriesForAssessment]);

  const courseOptions = useMemo(
    () => [
      { value: 'all', label: 'All courses' },
      ...entriesForAssessment.map((item) => ({
        value: item.subject.subjectCode,
        label: item.subject.subjectName
          ? `${item.subject.subjectCode} · ${item.subject.subjectName}`
          : item.subject.subjectCode,
      })),
    ],
    [entriesForAssessment]
  );

  // Both the summary card and the bars/details strictly follow the selected course.
  const displayedEntries = useMemo(() => {
    const filtered =
      effectiveCourse === 'all'
        ? entriesForAssessment
        : entriesForAssessment.filter((item) => item.subject.subjectCode === effectiveCourse);
    const list = filtered.slice();
    if (sortBy === 'high') list.sort((a, b) => b.pct - a.pct);
    else if (sortBy === 'low') list.sort((a, b) => a.pct - b.pct);
    return list;
  }, [entriesForAssessment, effectiveCourse, sortBy]);

  const summary = useMemo(() => {
    const earned = round1(displayedEntries.reduce((sum, item) => sum + item.score, 0));
    const max = round1(displayedEntries.reduce((sum, item) => sum + item.outOf, 0));
    const pct = max > 0 ? Math.round((earned / max) * 100) : 0;
    const single = displayedEntries.length === 1 ? displayedEntries[0] : null;
    return {
      earned,
      max,
      pct,
      band: band(pct),
      count: displayedEntries.length,
      totalPublished: semesterSubjects.length,
      single,
    };
  }, [displayedEntries, semesterSubjects.length]);

  const jumpToSubject = (code) => {
    setOpenCodes((prev) => {
      const next = new Set(prev);
      next.add(code);
      return next;
    });
    window.requestAnimationFrame(() => {
      const el = detailsRefs.current.get(code);
      if (el) {
        el.open = true;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  };

  if (state.status === 'loading') {
    return <Skeleton />;
  }

  if (state.status === 'error') {
    return (
      <div className="result-card erp-card result-state" role="alert">
        <h3>Couldn&apos;t load internal assessment marks</h3>
        <p>{state.error}</p>
        <button type="button" className="erp-btn erp-btn--primary" onClick={fetchMarks}>
          Try again
        </button>
      </div>
    );
  }

  if (state.subjects.length === 0) {
    return (
      <EmptyState
        title="Internal assessment marks not published yet"
        body="Your IA-1 and IA-2 marks will appear here once faculty submit them and your HOD approves the subject records."
      />
    );
  }

  const dashOffset = RING_CIRCUMFERENCE * (1 - Math.min(100, Math.max(0, summary.pct)) / 100);
  const assessmentTitle =
    assessment === 'overall'
      ? 'Overall percentage'
      : assessment === 'ia1'
        ? 'IA-1 percentage'
        : 'IA-2 percentage';

  return (
    <div className="ia-body">
      {/* Reference-aligned filters: Semester (full row on mobile) + Assessment + Course */}
      <div className="ia-filters" role="group" aria-label="Internal assessment filters">
        <div className="ia-filters__sem">
          <CustomSelect
            label="Semester"
            value={selectedSem}
            options={semesterOptions}
            onChange={(val) => {
              setSelectedSem(val);
              setCourse('all');
              setOpenCodes(new Set());
            }}
          />
        </div>
        <CustomSelect
          label="Assessment"
          value={assessment}
          options={ASSESSMENT_OPTIONS}
          onChange={(val) => {
            setAssessment(val);
            setOpenCodes(new Set());
          }}
        />
        <CustomSelect
          label="Course"
          value={effectiveCourse}
          options={courseOptions}
          onChange={setCourse}
        />
      </div>

      {displayedEntries.length === 0 ? (
        <EmptyState
          title={`No published ${assessment === 'overall' ? 'IA-1 or IA-2' : assessment.toUpperCase()} marks`}
          body="Marks for this semester and assessment have not been published yet. Try switching to another assessment or semester."
        />
      ) : (
        <>
          {/* Hero Summary Card */}
          <section className="erp-card ia-hero" aria-label="Internal assessment summary">
            <div
              className="ia-ring"
              role="img"
              aria-label={`Score ${fmtScore(summary.earned)} out of ${fmtScore(summary.max)} (${summary.pct}%)`}
            >
              <svg viewBox="0 0 128 128" aria-hidden="true">
                <circle
                  cx="64"
                  cy="64"
                  r={RING_RADIUS}
                  fill="none"
                  className="ia-ring__track"
                  strokeWidth="12"
                />
                <circle
                  cx="64"
                  cy="64"
                  r={RING_RADIUS}
                  fill="none"
                  stroke={summary.band.color}
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={RING_CIRCUMFERENCE}
                  strokeDashoffset={dashOffset}
                  className="ia-ring__fill"
                />
              </svg>
              <div className="ia-ring__center tabular-nums">
                <strong>{fmtScore(summary.earned)}</strong>
                <span>out of {fmtScore(summary.max)}</span>
              </div>
            </div>

            <dl className="ia-stats">
              <div className="ia-stat">
                <dt>{assessmentTitle}</dt>
                <dd className="tabular-nums">{summary.pct}%</dd>
              </div>

              {summary.single ? (
                <>
                  <div className="ia-stat">
                    <dt>{assessment === 'overall' ? 'Best assessment' : 'Assessment'}</dt>
                    <dd>
                      <span className="erp-chip erp-chip--info">
                        {summary.single.winner === 'Tie'
                          ? 'IA-1 & IA-2 tied'
                          : summary.single.winner}
                      </span>
                    </dd>
                  </div>
                  <div className="ia-stat">
                    <dt>Course attendance</dt>
                    <dd className="tabular-nums">{summary.single.subject.attPct}%</dd>
                  </div>
                </>
              ) : (
                <div className="ia-stat">
                  <dt>Subjects counted</dt>
                  <dd className="tabular-nums">
                    {summary.count}
                    {summary.totalPublished !== summary.count
                      ? ` of ${summary.totalPublished}`
                      : ''}
                  </dd>
                </div>
              )}

              <div className="ia-stat">
                <dt>Standing</dt>
                <dd>
                  <span className={`erp-chip erp-chip--${summary.band.key}`}>
                    {summary.band.label}
                  </span>
                </dd>
              </div>
            </dl>
          </section>

          {assessment === 'overall' && (
            <p className="result-note ia-note">
              Overall takes the better of IA-1 and IA-2 per subject (not the sum).
            </p>
          )}

          {/* Score by Subject */}
          <section className="erp-card ia-section-card" aria-labelledby="ia-bars-heading">
            <div className="result-card__head">
              <h2 id="ia-bars-heading" className="erp-card-title">
                Score by subject
                {assessment === 'overall' ? ' (Best of IA-1 / IA-2)' : ''}
              </h2>
              <span className="result-card__meta tabular-nums">
                {displayedEntries.length} course{displayedEntries.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="ia-bars">
              {displayedEntries.map((item) => {
                const b = band(item.pct);
                return (
                  <button
                    key={item.subject.subjectCode}
                    type="button"
                    className="ia-bar-row"
                    onClick={() => jumpToSubject(item.subject.subjectCode)}
                    aria-label={`${item.subject.subjectName || item.subject.subjectCode} ${fmtScore(item.score)} out of ${fmtScore(item.outOf)}, show details`}
                  >
                    <span className="ia-bar-row__code">{item.subject.subjectCode}</span>
                    <span className="ia-bar-track" aria-hidden="true">
                      <span
                        className="ia-bar-fill"
                        style={{ width: `${item.pct}%`, backgroundColor: b.color }}
                      />
                    </span>
                    <span className="ia-bar-row__score tabular-nums">
                      <strong>{fmtScore(item.score)}</strong>/{fmtScore(item.outOf)}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="ia-legend" aria-label="Performance bands">
              <span>
                <i style={{ backgroundColor: 'var(--safe-fg)' }} aria-hidden="true" />
                90%+
              </span>
              <span>
                <i style={{ backgroundColor: 'var(--info-fg)' }} aria-hidden="true" />
                75–89%
              </span>
              <span>
                <i style={{ backgroundColor: 'var(--warn-fg)' }} aria-hidden="true" />
                60–74%
              </span>
              <span>
                <i style={{ backgroundColor: 'var(--bad-fg)' }} aria-hidden="true" />
                Below 60%
              </span>
            </div>
          </section>

          {/* Subject Details Accordion */}
          <section className="ia-details-wrap" aria-labelledby="ia-details-heading">
            <div className="ia-details-head">
              <h2 id="ia-details-heading" className="erp-section-title">
                Subject details
              </h2>
              {displayedEntries.length > 1 && (
                <div className="ia-sortbar" role="group" aria-label="Sort subjects">
                  {SORT_OPTIONS.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      className={`ia-sort-pill ${sortBy === opt.key ? 'is-active' : ''}`}
                      aria-pressed={sortBy === opt.key}
                      onClick={() => setSortBy(opt.key)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="ia-cards">
              {displayedEntries.map((item) => {
                const { subject } = item;
                const b = band(item.pct);
                const isSingle = displayedEntries.length === 1;
                const isOpen = isSingle || openCodes.has(subject.subjectCode);
                const iaSummaryText =
                  assessment === 'overall'
                    ? [
                        subject.ia1
                          ? `${subject.ia1.label}: ${subject.ia1.entered ? (subject.ia1.absent ? 'AB' : fmtScore(subject.ia1.score)) : 'Pending'}`
                          : null,
                        subject.ia2
                          ? `${subject.ia2.label}: ${subject.ia2.entered ? (subject.ia2.absent ? 'AB' : fmtScore(subject.ia2.score)) : 'Pending'}`
                          : null,
                        item.winner === 'Tie' ? 'Tied' : `Best: ${item.winner}`,
                        `${item.pct}%`,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : `${item.absent ? 'Absent' : b.label} · ${item.pct}%`;

                return (
                  <details
                    key={subject.subjectCode}
                    className="ia-sub-card"
                    open={isOpen}
                    ref={(el) => {
                      if (el) detailsRefs.current.set(subject.subjectCode, el);
                      else detailsRefs.current.delete(subject.subjectCode);
                    }}
                    onToggle={(e) => {
                      if (isSingle) return;
                      const opened = e.currentTarget.open;
                      setOpenCodes((prev) => {
                        if (prev.has(subject.subjectCode) === opened) return prev;
                        const next = new Set(prev);
                        if (opened) next.add(subject.subjectCode);
                        else next.delete(subject.subjectCode);
                        return next;
                      });
                    }}
                  >
                    <summary className="ia-sub-summary">
                      <span
                        className="ia-sub-stripe"
                        style={{ backgroundColor: b.color }}
                        aria-hidden="true"
                      />
                      <span className="ia-sub-title">
                        <strong>
                          {subject.subjectName || subject.subjectCode}
                        </strong>
                        <small>
                          {subject.subjectCode} · {iaSummaryText}
                        </small>
                      </span>
                      <span className="ia-sub-pts tabular-nums">
                        {fmtScore(item.score)}
                        <small> / {fmtScore(item.outOf)}</small>
                      </span>
                      <Icon name="chevDown" size={16} className="ia-sub-chev" />
                    </summary>

                    <div className="ia-sub-body">
                      <div className="ia-sub-block">
                        <h3>
                          {assessment === 'overall'
                            ? 'IA-1 & IA-2 scores (better counts)'
                            : `${item.tests[0]?.label || assessment.toUpperCase()} score`}
                        </h3>
                        <div className="ia-comp-grid">
                          {item.tests.map((test) => {
                            const isCounted =
                              assessment === 'overall' &&
                              test.entered &&
                              (item.winnerKey === 'tie' || item.winnerKey === test.roleKey);
                            const testPct =
                              test.entered && test.max > 0
                                ? Math.round((test.score / test.max) * 100)
                                : 0;
                            const testBand = test.entered ? band(testPct) : null;
                            return (
                              <div
                                key={test.key}
                                className={`ia-comp-tile ${!test.entered ? 'is-na' : ''} ${test.absent || (test.entered && test.score === 0) ? 'is-zero' : ''} ${isCounted ? 'is-counted' : ''}`}
                              >
                                <div className="ia-comp-tile__top">
                                  <span>{test.label}</span>
                                  {isCounted && (
                                    <span className="ia-counted-tag">
                                      {item.winner === 'Tie' ? 'Tied' : 'Best'}
                                    </span>
                                  )}
                                </div>
                                <strong className="tabular-nums">
                                  {!test.entered ? (
                                    'Pending'
                                  ) : test.absent ? (
                                    'AB'
                                  ) : (
                                    <>
                                      {fmtScore(test.score)}
                                      <small> / {fmtScore(test.max)}</small>
                                    </>
                                  )}
                                </strong>
                                {test.entered && (
                                  <div className="ia-mini-track" aria-hidden="true">
                                    <span
                                      style={{
                                        width: `${testPct}%`,
                                        backgroundColor: testBand.color,
                                      }}
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {subject.otherComponents.length > 0 && (
                        <div className="ia-sub-block">
                          <h3>Other CE components</h3>
                          <div className="ia-comp-grid">
                            {subject.otherComponents.map((comp) => {
                              const compPct =
                                comp.entered && comp.max > 0
                                  ? Math.round((comp.score / comp.max) * 100)
                                  : 0;
                              const compBand = comp.entered ? band(compPct) : null;
                              return (
                                <div
                                  key={comp.key}
                                  className={`ia-comp-tile ${!comp.entered ? 'is-na' : ''} ${comp.absent || (comp.entered && comp.score === 0) ? 'is-zero' : ''}`}
                                >
                                  <div className="ia-comp-tile__top">
                                    <span>{comp.label}</span>
                                  </div>
                                  <strong className="tabular-nums">
                                    {!comp.entered ? (
                                      'Pending'
                                    ) : comp.absent ? (
                                      'AB'
                                    ) : (
                                      <>
                                        {fmtScore(comp.score)}
                                        <small> / {fmtScore(comp.max)}</small>
                                      </>
                                    )}
                                  </strong>
                                  {comp.entered && (
                                    <div className="ia-mini-track" aria-hidden="true">
                                      <span
                                        style={{
                                          width: `${compPct}%`,
                                          backgroundColor: compBand.color,
                                        }}
                                      />
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div className="ia-sub-meta tabular-nums">
                        {subject.calc?.bestMax > 0 && (
                          <span>
                            Best IA into CE: <strong>{fmtScore(subject.calc.best)}/{fmtScore(subject.calc.bestMax)}</strong>
                          </span>
                        )}
                        {subject.calc && (
                          <span>
                            CE total: <strong>{fmtScore(subject.calc.total)}/{fmtScore(subject.ceMax)}</strong>
                          </span>
                        )}
                        <span>Attendance: {subject.attPct}%</span>
                        <span>
                          {subject.hasPractical ? 'Practical' : 'Theory'} · {subject.courseType}
                        </span>
                        {subject.reviewedAt && (
                          <span>Approved: {formatShortDate(subject.reviewedAt)}</span>
                        )}
                      </div>
                    </div>
                  </details>
                );
              })}
            </div>

            <p className="result-note">
              Click any subject bar or card to expand its full marks breakdown.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
