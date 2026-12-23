import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import CustomSelect from '../../shared/CustomSelect';
import Icon from '../../shared/icons';
import { formatShortDate } from '../../lib/formatUtils';
import { loadStudentInternalMarks } from '../../lib/studentApi';
import {
  band,
  fmtScore,
  normalizeSubject,
  round1,
  semOptionLabel,
} from './internalMarksUtils';

const ASSESSMENT_OPTIONS = [
  { value: 'overall', label: 'Overall (Best of IA-1 / IA-2)' },
  { value: 'ia1', label: 'Internal Assessment 1 (IA-1)' },
  { value: 'ia2', label: 'Internal Assessment 2 (IA-2)' },
];

const SORT_OPTIONS = [
  { key: 'default', label: 'Default' },
  { key: 'high', label: 'Highest' },
  { key: 'low', label: 'Lowest' },
];

const MINI_RING_RADIUS = 22;
const MINI_RING_CIRCUMFERENCE = 2 * Math.PI * MINI_RING_RADIUS;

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

function EmptyState({ title, body }) {
  return (
    <div className="result-card erp-card result-state oa-panel-in">
      <h3>{title}</h3>
      <p>{body}</p>
    </div>
  );
}

function Skeleton() {
  return (
    <div aria-busy="true" aria-label="Loading internal assessment marks" className="grid gap-3">
      <div className="erp-skel h-20" />
      <div className="erp-skel h-80" />
    </div>
  );
}

function IaDetailStrip({ item, assessment }) {
  const { subject } = item;
  return (
    <div className="oa-detail">
      <div className="oa-detail__grid">
        {item.tests.map((test) => {
          const isCounted =
            assessment === 'overall' &&
            test.entered &&
            (item.winnerKey === 'tie' || item.winnerKey === test.roleKey);
          const testPct =
            test.entered && test.max > 0 ? Math.round((test.score / test.max) * 100) : 0;
          const testBand = test.entered ? band(testPct) : null;

          return (
            <div
              key={test.key}
              className={`oa-detail__tile ${!test.entered ? 'is-na' : ''} ${isCounted ? 'is-counted' : ''}`}
            >
              <div className="oa-detail__tile-top">
                <span>{test.label}</span>
                {isCounted ? (
                  <span className="oa-counted-pill">{item.winner === 'Tie' ? 'Tied' : 'Best'}</span>
                ) : (
                  test.entered && !test.absent && <span className="tabular-nums">{testPct}%</span>
                )}
              </div>
              <div className="oa-detail__tile-val tabular-nums">
                {!test.entered ? (
                  <span className="oa-muted">Pending</span>
                ) : test.absent ? (
                  <span className="oa-ab">AB</span>
                ) : (
                  <>
                    <strong>{fmtScore(test.score)}</strong>
                    <small>/{fmtScore(test.max)}</small>
                  </>
                )}
              </div>
              <div className="oa-detail__bar" aria-hidden="true">
                <span
                  style={{
                    transform: `scaleX(${test.entered ? testPct / 100 : 0})`,
                    backgroundColor: testBand ? testBand.color : 'transparent',
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="oa-detail__foot tabular-nums">
        <div className="oa-ledger">
          <span>
            {assessment === 'overall' ? 'Selected best' : 'Score'}{' '}
            <strong>{fmtScore(item.score)}/{fmtScore(item.outOf)}</strong>
          </span>
          {subject.calc?.bestMax > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                Scaled into CE{' '}
                <strong>{fmtScore(subject.calc.best)}/{fmtScore(subject.calc.bestMax)}</strong>
              </span>
            </>
          )}
        </div>
        {subject.reviewedAt && (
          <span className="oa-detail__date">
            Approved {formatShortDate(subject.reviewedAt)}
          </span>
        )}
      </div>
    </div>
  );
}

export default function InternalAssessmentTab({ loadMarks = loadStudentInternalMarks }) {
  const [state, setState] = useState({ status: 'loading', subjects: [], error: '' });
  const [selectedSem, setSelectedSem] = useState(null);
  const [assessment, setAssessment] = useState('overall');
  const [course, setCourse] = useState('all');
  const [sortBy, setSortBy] = useState('default');
  const [expandedCodes, setExpandedCodes] = useState(() => new Set());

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

  const totals = useMemo(() => {
    let ia1Earned = 0;
    let ia1Max = 0;
    let ia2Earned = 0;
    let ia2Max = 0;
    let ceBestEarned = 0;
    let ceBestMax = 0;

    for (const item of displayedEntries) {
      const { ia1, ia2, calc } = item.subject;
      if (ia1?.entered) {
        ia1Earned = round1(ia1Earned + ia1.score);
        ia1Max = round1(ia1Max + ia1.max);
      }
      if (ia2?.entered) {
        ia2Earned = round1(ia2Earned + ia2.score);
        ia2Max = round1(ia2Max + ia2.max);
      }
      if (calc?.bestMax > 0) {
        ceBestEarned = round1(ceBestEarned + Number(calc.best || 0));
        ceBestMax = round1(ceBestMax + Number(calc.bestMax || 0));
      }
    }

    const earned = round1(displayedEntries.reduce((sum, item) => sum + item.score, 0));
    const max = round1(displayedEntries.reduce((sum, item) => sum + item.outOf, 0));
    const pct = max > 0 ? Math.round((earned / max) * 100) : 0;

    const approvalDates = [
      ...new Set(
        displayedEntries
          .map((item) => (item.subject.reviewedAt ? formatShortDate(item.subject.reviewedAt) : null))
          .filter(Boolean)
      ),
    ];

    return {
      earned,
      max,
      pct,
      band: band(pct),
      count: displayedEntries.length,
      ia1Earned,
      ia1Max,
      ia2Earned,
      ia2Max,
      ceBestEarned,
      ceBestMax,
      approvedLabel:
        approvalDates.length === 1
          ? approvalDates[0]
          : approvalDates.length > 1
            ? 'Multiple dates'
            : null,
    };
  }, [displayedEntries]);

  const toggleRow = (code) => {
    setExpandedCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  if (state.status === 'loading') {
    return <Skeleton />;
  }

  if (state.status === 'error') {
    return (
      <div className="result-card erp-card result-state oa-panel-in" role="alert">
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

  const dashOffset = MINI_RING_CIRCUMFERENCE * (1 - Math.min(100, Math.max(0, totals.pct)) / 100);
  const headingLabel =
    assessment === 'overall'
      ? 'Best of IA-1 / IA-2'
      : assessment === 'ia1'
        ? 'Internal Assessment 1'
        : 'Internal Assessment 2';
  const showIa1Col = assessment !== 'ia2';
  const showIa2Col = assessment !== 'ia1';
  const showBestCol = assessment === 'overall';
  const totalCols = 2 + (showIa1Col ? 1 : 0) + (showIa2Col ? 1 : 0) + (showBestCol ? 1 : 0) + 1;
  const animKey = `${selectedSem}-${assessment}-${effectiveCourse}-${sortBy}`;

  return (
    <div className="oa-body oa-panel-in">
      {/* Unified Filter Bar */}
      <div className="ia-filters oa-filters" role="group" aria-label="Internal assessment filters">
        <div className="ia-filters__sem">
          <CustomSelect
            label="Semester"
            value={selectedSem}
            options={semesterOptions}
            onChange={(val) => {
              setSelectedSem(val);
              setCourse('all');
              setExpandedCodes(new Set());
            }}
          />
        </div>
        <CustomSelect
          label="Assessment"
          value={assessment}
          options={ASSESSMENT_OPTIONS}
          onChange={(val) => {
            setAssessment(val);
            setExpandedCodes(new Set());
          }}
        />
        <CustomSelect
          label="Course"
          value={effectiveCourse}
          options={courseOptions}
          onChange={(val) => {
            setCourse(val);
            if (val !== 'all') setExpandedCodes(new Set([val]));
          }}
        />
      </div>

      {displayedEntries.length === 0 ? (
        <EmptyState
          title={`No published ${assessment === 'overall' ? 'IA-1 or IA-2' : assessment.toUpperCase()} marks`}
          body="Marks for this semester and assessment have not been published yet. Try switching to another assessment or semester."
        />
      ) : (
        <>
          {/* Calm Single-Row Summary */}
          <section className="erp-card oa-summary" aria-label="Internal assessment summary">
            <div className="oa-summary__lead">
              <div
                className="oa-ring"
                role="img"
                aria-label={`${headingLabel}: ${totals.pct}%`}
              >
                <svg viewBox="0 0 52 52" aria-hidden="true">
                  <circle
                    cx="26"
                    cy="26"
                    r={MINI_RING_RADIUS}
                    fill="none"
                    className="ia-ring__track"
                    strokeWidth="4.5"
                  />
                  <circle
                    key={animKey}
                    cx="26"
                    cy="26"
                    r={MINI_RING_RADIUS}
                    fill="none"
                    stroke={totals.band.color}
                    strokeWidth="4.5"
                    strokeLinecap="round"
                    strokeDasharray={MINI_RING_CIRCUMFERENCE}
                    style={{ '--ring-target': dashOffset, '--ring-full': MINI_RING_CIRCUMFERENCE }}
                    className="oa-ring__fill"
                  />
                </svg>
                <span className="oa-ring__pct tabular-nums">{totals.pct}%</span>
              </div>

              <div className="oa-summary__text">
                <h2 className="oa-summary__title">
                  {headingLabel}
                  <span className="oa-summary__score tabular-nums">
                    {fmtScore(totals.earned)}<small>/{fmtScore(totals.max)}</small>
                  </span>
                </h2>
                <p className="oa-summary__meta tabular-nums">
                  {totals.count} course{totals.count === 1 ? '' : 's'}
                  {assessment === 'overall' ? ' · Higher exam counts per subject' : ''}
                  {totals.approvedLabel ? ` · Approved ${totals.approvedLabel}` : ''}
                </p>
              </div>
            </div>

            <div className="oa-summary__right">
              <span className={`erp-chip erp-chip--${totals.band.key}`}>{totals.band.label}</span>
              {displayedEntries.length > 1 && (
                <div className="oa-sort" role="group" aria-label="Sort subjects">
                  {SORT_OPTIONS.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      className={`oa-sort__btn ${sortBy === opt.key ? 'is-active' : ''}`}
                      aria-pressed={sortBy === opt.key}
                      onClick={() => setSortBy(opt.key)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Desktop: Unified Calm Marksheet Table */}
          <section className="oa-table-card" aria-label="Internal assessment marks by subject">
            <div className="oa-table-scroll">
              <table className="oa-table">
                <thead>
                  <tr>
                    <th scope="col" className="oa-col-subj">Subject</th>
                    {showIa1Col && <th scope="col" className="num">IA-1</th>}
                    {showIa2Col && <th scope="col" className="num">IA-2</th>}
                    {showBestCol && <th scope="col" className="num">Best</th>}
                    <th scope="col" className="num">Into CE</th>
                    <th scope="col" className="oa-col-chev" aria-label="Row details" />
                  </tr>
                </thead>
                <tbody key={animKey}>
                  {displayedEntries.map((item, idx) => {
                    const { subject } = item;
                    const b = band(item.pct);
                    const isOpen =
                      displayedEntries.length === 1 || expandedCodes.has(subject.subjectCode);
                    const ia1Winner =
                      assessment === 'overall' &&
                      subject.ia1?.entered &&
                      (item.winnerKey === 'ia1' || item.winnerKey === 'tie');
                    const ia2Winner =
                      assessment === 'overall' &&
                      subject.ia2?.entered &&
                      (item.winnerKey === 'ia2' || item.winnerKey === 'tie');

                    return (
                      <Fragment key={subject.subjectCode}>
                        <tr
                          className={`oa-row oa-row-in ${isOpen ? 'is-open' : ''}`}
                          style={{ '--row-idx': Math.min(idx, 10) }}
                          onClick={() => toggleRow(subject.subjectCode)}
                          aria-expanded={isOpen}
                        >
                          <td className="oa-col-subj">
                            <div className="oa-subj-name">
                              {subject.subjectName || subject.subjectCode}
                            </div>
                            <div className="oa-subj-meta">
                              <span className="oa-mono">{subject.subjectCode}</span>
                              {assessment === 'overall' && (
                                <span className="oa-winner-note">
                                  {item.winner === 'Tie' ? 'IA-1 & IA-2 tied' : `Best: ${item.winner}`}
                                </span>
                              )}
                            </div>
                          </td>

                          {showIa1Col && (
                            <td className="num tabular-nums oa-cell-num">
                              {!subject.ia1?.entered ? (
                                <span className="oa-muted">—</span>
                              ) : subject.ia1.absent ? (
                                <span className="oa-ab">AB</span>
                              ) : (
                                <>
                                  <span className={ia1Winner ? 'oa-val-win' : 'oa-val-dim'}>
                                    {fmtScore(subject.ia1.score)}
                                  </span>
                                  <small>/{fmtScore(subject.ia1.max)}</small>
                                </>
                              )}
                            </td>
                          )}

                          {showIa2Col && (
                            <td className="num tabular-nums oa-cell-num">
                              {!subject.ia2?.entered ? (
                                <span className="oa-muted">—</span>
                              ) : subject.ia2.absent ? (
                                <span className="oa-ab">AB</span>
                              ) : (
                                <>
                                  <span className={ia2Winner ? 'oa-val-win' : 'oa-val-dim'}>
                                    {fmtScore(subject.ia2.score)}
                                  </span>
                                  <small>/{fmtScore(subject.ia2.max)}</small>
                                </>
                              )}
                            </td>
                          )}

                          {showBestCol && (
                            <td className="num tabular-nums oa-cell-other">
                              <div className="oa-cell-other__main">
                                <strong>{fmtScore(item.score)}</strong>
                                <small>/{fmtScore(item.outOf)}</small>
                              </div>
                              <div className={`oa-pct-text is-${b.key}`}>{item.pct}%</div>
                            </td>
                          )}

                          <td className="num tabular-nums oa-cell-ce">
                            {subject.calc?.bestMax > 0 ? (
                              <>
                                <div className="oa-cell-ce__main">
                                  <strong>{fmtScore(subject.calc.best)}</strong>
                                  <small>/{fmtScore(subject.calc.bestMax)}</small>
                                </div>
                                {!showBestCol && (
                                  <div className={`oa-pct-text is-${b.key}`}>{item.pct}%</div>
                                )}
                              </>
                            ) : (
                              '—'
                            )}
                          </td>

                          <td className="oa-col-chev">
                            <button
                              type="button"
                              className="oa-row-toggle"
                              aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${subject.subjectCode} details`}
                              aria-expanded={isOpen}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleRow(subject.subjectCode);
                              }}
                            >
                              <Icon name="chevDown" size={14} className={isOpen ? 'is-open' : ''} />
                            </button>
                          </td>
                        </tr>

                        <tr className={`oa-detail-row ${isOpen ? 'is-open' : ''}`} aria-hidden={!isOpen}>
                          <td colSpan={totalCols}>
                            <div className="oa-collapse">
                              <div className="oa-collapse__inner">
                                <IaDetailStrip item={item} assessment={assessment} />
                              </div>
                            </div>
                          </td>
                        </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
                {displayedEntries.length > 1 && (
                  <tfoot>
                    <tr>
                      <td className="oa-col-subj">Total</td>
                      {showIa1Col && (
                        <td className="num tabular-nums">
                          {totals.ia1Max > 0 ? (
                            <>
                              <strong>{fmtScore(totals.ia1Earned)}</strong>
                              <small>/{fmtScore(totals.ia1Max)}</small>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                      )}
                      {showIa2Col && (
                        <td className="num tabular-nums">
                          {totals.ia2Max > 0 ? (
                            <>
                              <strong>{fmtScore(totals.ia2Earned)}</strong>
                              <small>/{fmtScore(totals.ia2Max)}</small>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                      )}
                      {showBestCol && (
                        <td className="num tabular-nums">
                          <div className="oa-cell-other__main">
                            <strong>{fmtScore(totals.earned)}</strong>
                            <small>/{fmtScore(totals.max)}</small>
                          </div>
                          <div className={`oa-pct-text is-${totals.band.key}`}>{totals.pct}%</div>
                        </td>
                      )}
                      <td className="num tabular-nums">
                        {totals.ceBestMax > 0 ? (
                          <div className="oa-cell-ce__main">
                            <strong>{fmtScore(totals.ceBestEarned)}</strong>
                            <small>/{fmtScore(totals.ceBestMax)}</small>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="oa-col-chev" />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </section>

          <p className="result-note oa-foot-note">
            Click any row to compare IA-1 and IA-2 visually and see how much counts into CE.
          </p>

          {/* Mobile: Compact Clean Cards (< 900px) */}
          <div className="oa-mobile-cards" aria-label="Internal assessment marks by subject">
            {displayedEntries.map((item, idx) => {
              const { subject } = item;
              const b = band(item.pct);

              return (
                <article
                  key={`${animKey}-${subject.subjectCode}`}
                  className="oa-mcard oa-row-in"
                  style={{ '--row-idx': Math.min(idx, 10) }}
                >
                  <header className="oa-mcard__head">
                    <div className="min-w-0">
                      <h3>{subject.subjectName || subject.subjectCode}</h3>
                      <div className="oa-subj-meta">
                        <span className="oa-mono">{subject.subjectCode}</span>
                        {assessment === 'overall' && (
                          <span>{item.winner === 'Tie' ? 'Tied' : `Best: ${item.winner}`}</span>
                        )}
                      </div>
                    </div>
                    <div className="oa-mcard__score tabular-nums">
                      <strong>{fmtScore(item.score)}/{fmtScore(item.outOf)}</strong>
                      <span className={`oa-pct-text is-${b.key}`}>{item.pct}%</span>
                    </div>
                  </header>

                  <div className="oa-mcard__grid">
                    {item.tests.map((test) => (
                      <div key={test.key} className="oa-mcard__cell">
                        <span>{test.label}</span>
                        <strong className="tabular-nums">
                          {!test.entered
                            ? '—'
                            : test.absent
                              ? 'AB'
                              : `${fmtScore(test.score)}/${fmtScore(test.max)}`}
                        </strong>
                      </div>
                    ))}
                    {subject.calc?.bestMax > 0 && (
                      <div className="oa-mcard__cell">
                        <span>Into CE</span>
                        <strong className="tabular-nums">
                          {fmtScore(subject.calc.best)}/{fmtScore(subject.calc.bestMax)}
                        </strong>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
