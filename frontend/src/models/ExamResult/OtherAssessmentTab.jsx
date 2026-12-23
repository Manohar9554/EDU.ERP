import { useCallback, useEffect, useMemo, useState } from 'react';
import CustomSelect from '../../shared/CustomSelect';
import Icon from '../../shared/icons';
import { formatShortDate } from '../../lib/formatUtils';
import { loadStudentInternalMarks } from '../../lib/studentApi';
import {
  RING_CIRCUMFERENCE,
  RING_RADIUS,
  band,
  fmtScore,
  normalizeSubject,
  round1,
  semOptionLabel,
} from './internalMarksUtils';

const SORT_OPTIONS = [
  { key: 'default', label: 'Default order' },
  { key: 'high', label: 'Highest first' },
  { key: 'low', label: 'Lowest first' },
];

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
    <div aria-busy="true" aria-label="Loading other assessment marks" className="grid gap-6">
      <div className="erp-skel h-40" />
      <div className="erp-skel h-24" />
      <div className="erp-skel h-56" />
      <div className="erp-skel h-56" />
    </div>
  );
}

export default function OtherAssessmentTab({ loadMarks = loadStudentInternalMarks }) {
  const [state, setState] = useState({ status: 'loading', subjects: [], error: '' });
  const [selectedSem, setSelectedSem] = useState(null);
  const [componentKey, setComponentKey] = useState('all');
  const [course, setCourse] = useState('all');
  const [sortBy, setSortBy] = useState('default');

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
        error: err?.message || 'Unable to load other assessment marks.',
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
    return state.subjects
      .filter((s) => Number(s.semester) === Number(selectedSem))
      .filter((s) => s.otherComponents.length > 0);
  }, [state.subjects, selectedSem]);

  // Distinct non-IA components present in the selected semester (Assignment, MCQ, Journal, Practical, Viva, Attendance).
  const componentSummaries = useMemo(() => {
    const buckets = new Map();
    for (const subject of semesterSubjects) {
      for (const comp of subject.otherComponents) {
        if (!buckets.has(comp.key)) {
          buckets.set(comp.key, {
            key: comp.key,
            label: comp.label,
            earned: 0,
            max: 0,
            enteredCount: 0,
            subjectCount: 0,
          });
        }
        const b = buckets.get(comp.key);
        b.subjectCount += 1;
        if (comp.entered) {
          b.earned = round1(b.earned + comp.score);
          b.max = round1(b.max + comp.max);
          b.enteredCount += 1;
        }
      }
    }
    return [...buckets.values()].map((b) => ({
      ...b,
      pct: b.max > 0 ? Math.round((b.earned / b.max) * 100) : 0,
    }));
  }, [semesterSubjects]);

  const effectiveComponent = useMemo(() => {
    if (componentKey === 'all') return 'all';
    return componentSummaries.some((c) => c.key === componentKey) ? componentKey : 'all';
  }, [componentKey, componentSummaries]);

  const componentOptions = useMemo(
    () => [
      { value: 'all', label: 'All components' },
      ...componentSummaries.map((c) => ({ value: c.key, label: c.label })),
    ],
    [componentSummaries]
  );

  const itemsForComponent = useMemo(() => {
    return semesterSubjects
      .map((subject) => {
        const comps =
          effectiveComponent === 'all'
            ? subject.otherComponents
            : subject.otherComponents.filter((c) => c.key === effectiveComponent);
        if (comps.length === 0) return null;

        const earned = round1(comps.reduce((sum, c) => sum + (c.entered ? c.score : 0), 0));
        const max = round1(comps.reduce((sum, c) => sum + c.max, 0));
        const enteredCount = comps.filter((c) => c.entered).length;
        const pct = max > 0 ? Math.round((earned / max) * 100) : 0;

        // Full non-IA total for the reconciliation footer (even when filtering one component).
        const allOtherEarned = round1(
          subject.otherComponents.reduce((sum, c) => sum + (c.entered ? c.score : 0), 0)
        );
        const allOtherMax = round1(subject.otherComponents.reduce((sum, c) => sum + c.max, 0));

        return {
          subject,
          components: comps,
          earned,
          max,
          enteredCount,
          totalCount: comps.length,
          pct,
          allOtherEarned,
          allOtherMax,
        };
      })
      .filter(Boolean);
  }, [semesterSubjects, effectiveComponent]);

  const effectiveCourse = useMemo(() => {
    if (course === 'all') return 'all';
    return itemsForComponent.some((item) => item.subject.subjectCode === course) ? course : 'all';
  }, [course, itemsForComponent]);

  const courseOptions = useMemo(
    () => [
      { value: 'all', label: 'All courses' },
      ...itemsForComponent.map((item) => ({
        value: item.subject.subjectCode,
        label: item.subject.subjectName
          ? `${item.subject.subjectCode} · ${item.subject.subjectName}`
          : item.subject.subjectCode,
      })),
    ],
    [itemsForComponent]
  );

  const displayedItems = useMemo(() => {
    const filtered =
      effectiveCourse === 'all'
        ? itemsForComponent
        : itemsForComponent.filter((item) => item.subject.subjectCode === effectiveCourse);
    const list = filtered.slice();
    if (sortBy === 'high') list.sort((a, b) => b.pct - a.pct);
    else if (sortBy === 'low') list.sort((a, b) => a.pct - b.pct);
    return list;
  }, [itemsForComponent, effectiveCourse, sortBy]);

  const summary = useMemo(() => {
    const earned = round1(displayedItems.reduce((sum, item) => sum + item.earned, 0));
    const max = round1(displayedItems.reduce((sum, item) => sum + item.max, 0));
    const enteredSlots = displayedItems.reduce((sum, item) => sum + item.enteredCount, 0);
    const totalSlots = displayedItems.reduce((sum, item) => sum + item.totalCount, 0);
    const pct = max > 0 ? Math.round((earned / max) * 100) : 0;
    return {
      earned,
      max,
      enteredSlots,
      totalSlots,
      pct,
      band: band(pct),
      subjectCount: displayedItems.length,
    };
  }, [displayedItems]);

  if (state.status === 'loading') {
    return <Skeleton />;
  }

  if (state.status === 'error') {
    return (
      <div className="result-card erp-card result-state" role="alert">
        <h3>Couldn&apos;t load other assessment marks</h3>
        <p>{state.error}</p>
        <button type="button" className="erp-btn erp-btn--primary" onClick={fetchMarks}>
          Try again
        </button>
      </div>
    );
  }

  if (state.subjects.length === 0 || semesterSubjects.length === 0) {
    return (
      <EmptyState
        title="Other assessment marks not published yet"
        body="Your assignment, MCQ, journal, practical, viva, and attendance marks will appear here once faculty submit them and your HOD approves the subject records."
      />
    );
  }

  const dashOffset = RING_CIRCUMFERENCE * (1 - Math.min(100, Math.max(0, summary.pct)) / 100);
  const selectedComponentLabel =
    effectiveComponent === 'all'
      ? 'Other CE components'
      : componentSummaries.find((c) => c.key === effectiveComponent)?.label || 'Component';

  return (
    <div className="oa-body">
      {/* Filters */}
      <div className="ia-filters" role="group" aria-label="Other assessment filters">
        <div className="ia-filters__sem">
          <CustomSelect
            label="Semester"
            value={selectedSem}
            options={semesterOptions}
            onChange={(val) => {
              setSelectedSem(val);
              setComponentKey('all');
              setCourse('all');
            }}
          />
        </div>
        <CustomSelect
          label="Component"
          value={effectiveComponent}
          options={componentOptions}
          onChange={setComponentKey}
        />
        <CustomSelect
          label="Course"
          value={effectiveCourse}
          options={courseOptions}
          onChange={setCourse}
        />
      </div>

      {/* Hero Summary */}
      <section className="erp-card oa-hero" aria-label="Other assessment summary">
        <div className="oa-hero__lead">
          <div
            className="ia-ring oa-ring"
            role="img"
            aria-label={`${selectedComponentLabel}: ${fmtScore(summary.earned)} out of ${fmtScore(summary.max)} (${summary.pct}%)`}
          >
            <svg viewBox="0 0 128 128" aria-hidden="true">
              <circle
                cx="64"
                cy="64"
                r={RING_RADIUS}
                fill="none"
                className="ia-ring__track"
                strokeWidth="10"
              />
              <circle
                cx="64"
                cy="64"
                r={RING_RADIUS}
                fill="none"
                stroke={summary.band.color}
                strokeWidth="10"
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

          <div className="oa-hero__copy">
            <span className="oa-eyebrow">Continuous Evaluation</span>
            <h2>{selectedComponentLabel}</h2>
            <p>
              Non-IA components across{' '}
              <strong>
                {summary.subjectCount} course{summary.subjectCount === 1 ? '' : 's'}
              </strong>
              —assignments, practicals, journals, vivas, MCQs, and attendance marks.
            </p>
          </div>
        </div>

        <dl className="oa-kpis">
          <div className="oa-kpi">
            <dt>Score</dt>
            <dd className="tabular-nums">{summary.pct}%</dd>
          </div>
          <div className="oa-kpi">
            <dt>Subjects</dt>
            <dd className="tabular-nums">{summary.subjectCount}</dd>
          </div>
          <div className="oa-kpi">
            <dt>Components</dt>
            <dd className="tabular-nums">
              {summary.enteredSlots}
              <span>/{summary.totalSlots}</span>
            </dd>
          </div>
          <div className="oa-kpi">
            <dt>Standing</dt>
            <dd>
              <span className={`erp-chip erp-chip--${summary.band.key}`}>
                {summary.band.label}
              </span>
            </dd>
          </div>
        </dl>
      </section>

      {/* Interactive Component Average Ribbon */}
      {componentSummaries.length > 1 && effectiveCourse === 'all' && (
        <section className="oa-ribbon-wrap" aria-label="Component averages">
          <div className="oa-ribbon">
            {componentSummaries.map((comp) => {
              const b = band(comp.pct);
              const isActive = effectiveComponent === comp.key;
              return (
                <button
                  key={comp.key}
                  type="button"
                  className={`oa-ribbon-chip ${isActive ? 'is-active' : ''}`}
                  aria-pressed={isActive}
                  onClick={() => setComponentKey((prev) => (prev === comp.key ? 'all' : comp.key))}
                >
                  <div className="oa-ribbon-chip__top">
                    <span>{comp.label}</span>
                    <strong className="tabular-nums">{comp.pct}%</strong>
                  </div>
                  <div className="oa-ribbon-chip__meta tabular-nums">
                    {fmtScore(comp.earned)}/{fmtScore(comp.max)} · {comp.subjectCount} subj
                  </div>
                  <div className="oa-ribbon-chip__bar" aria-hidden="true">
                    <span style={{ width: `${comp.pct}%`, backgroundColor: b.color }} />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Per-Subject Breakdown Cards */}
      <section className="oa-list-wrap" aria-labelledby="oa-subjects-heading">
        <div className="ia-details-head">
          <div>
            <h2 id="oa-subjects-heading" className="erp-section-title">
              Subject breakdown
            </h2>
            <p className="result-note">
              Component marks shown directly per approved course. Click any component pill above to filter.
            </p>
          </div>
          {displayedItems.length > 1 && (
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

        <div className="oa-cards">
          {displayedItems.map((item) => {
            const { subject } = item;
            const b = band(item.pct);
            const gridColsClass =
              item.components.length === 1
                ? 'is-cols-1'
                : item.components.length === 3
                  ? 'is-cols-3'
                  : item.components.length === 4
                    ? 'is-cols-4'
                    : 'is-cols-5';

            return (
              <article key={subject.subjectCode} className="oa-card">
                <div
                  className="oa-card__accent"
                  style={{ backgroundColor: b.color }}
                  aria-hidden="true"
                />

                <header className="oa-card__head">
                  <div className="oa-card__title-group">
                    <div className="oa-card__badges">
                      <span className="oa-code-badge">{subject.subjectCode}</span>
                      {subject.courseType && (
                        <span className="oa-type-badge">{subject.courseType}</span>
                      )}
                      <span className="oa-type-badge is-quiet">
                        {subject.hasPractical ? 'Practical' : 'Theory'}
                      </span>
                    </div>
                    <h3 className="oa-card__name">
                      {subject.subjectName || subject.subjectCode}
                    </h3>
                  </div>

                  <div className="oa-card__total tabular-nums">
                    <div className="oa-card__score">
                      <strong>{fmtScore(item.earned)}</strong>
                      <span>/{fmtScore(item.max)}</span>
                    </div>
                    <span className={`erp-chip erp-chip--${b.key} oa-pct-chip`}>
                      {item.pct}%
                    </span>
                  </div>
                </header>

                <div className={`oa-tile-grid ${gridColsClass}`}>
                  {item.components.map((comp) => {
                    const compPct =
                      comp.entered && comp.max > 0
                        ? Math.round((comp.score / comp.max) * 100)
                        : 0;
                    const compBand = comp.entered ? band(compPct) : null;
                    const isAtt = comp.rule === 'attendance_slab' || comp.key === 'attendance';

                    return (
                      <div
                        key={comp.key}
                        className={`oa-tile ${!comp.entered ? 'is-na' : ''} ${comp.absent || (comp.entered && comp.score === 0) ? 'is-zero' : ''}`}
                      >
                        <div className="oa-tile__top">
                          <span className="oa-tile__label">{comp.label}</span>
                          {comp.entered && !comp.absent && (
                            <span
                              className="oa-tile__pct tabular-nums"
                              style={{ color: compBand.color }}
                            >
                              {compPct}%
                            </span>
                          )}
                        </div>

                        <div className="oa-tile__value tabular-nums">
                          {!comp.entered ? (
                            <span className="oa-tile__pending">Pending</span>
                          ) : comp.absent ? (
                            <span className="oa-tile__ab">AB</span>
                          ) : (
                            <>
                              <strong>{fmtScore(comp.score)}</strong>
                              <small>/{fmtScore(comp.max)}</small>
                            </>
                          )}
                        </div>

                        <div className="oa-tile__track" aria-hidden="true">
                          <span
                            style={{
                              width: comp.entered ? `${compPct}%` : '0%',
                              backgroundColor: compBand ? compBand.color : 'transparent',
                            }}
                          />
                        </div>

                        {isAtt && Number.isFinite(Number(subject.attPct)) && (
                          <span className="oa-tile__hint tabular-nums">
                            {subject.attPct}% class attendance
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                <footer className="oa-card__foot tabular-nums">
                  <div className="oa-ledger">
                    <span>
                      Other CE <strong>{fmtScore(item.allOtherEarned)}/{fmtScore(item.allOtherMax)}</strong>
                    </span>
                    {subject.calc?.bestMax > 0 && (
                      <>
                        <span className="oa-ledger__op" aria-hidden="true">+</span>
                        <span>
                          Best IA <strong>{fmtScore(subject.calc.best)}/{fmtScore(subject.calc.bestMax)}</strong>
                        </span>
                      </>
                    )}
                    {subject.calc && (
                      <>
                        <span className="oa-ledger__op" aria-hidden="true">=</span>
                        <span className="oa-ledger__total">
                          CE Total <strong>{fmtScore(subject.calc.total)}/{fmtScore(subject.ceMax)}</strong>
                        </span>
                      </>
                    )}
                  </div>

                  {subject.reviewedAt && (
                    <span className="oa-approved">
                      <Icon name="checkCircle" size={14} />
                      Approved {formatShortDate(subject.reviewedAt)}
                    </span>
                  )}
                </footer>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
