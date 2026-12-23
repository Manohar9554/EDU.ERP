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

const SORT_OPTIONS = [
  { key: 'default', label: 'Default' },
  { key: 'high', label: 'Highest' },
  { key: 'low', label: 'Lowest' },
];

const COMP_ORDER = ['assignment', 'mcq', 'journal', 'practical', 'viva', 'attendance'];

const MINI_RING_RADIUS = 22;
const MINI_RING_CIRCUMFERENCE = 2 * Math.PI * MINI_RING_RADIUS;

function compSortWeight(key = '') {
  const idx = COMP_ORDER.indexOf(String(key).toLowerCase());
  return idx >= 0 ? idx : COMP_ORDER.length;
}

function shortCompLabel(comp) {
  const key = String(comp.key || '').toLowerCase();
  if (key === 'assignment') return 'Assign';
  if (key === 'journal') return 'Journal';
  if (key === 'practical') return 'Practical';
  if (key === 'viva') return 'Viva';
  if (key === 'mcq') return 'MCQ';
  if (key === 'attendance') return 'Att';
  return comp.label || comp.key;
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
    <div aria-busy="true" aria-label="Loading other assessment marks" className="grid gap-4">
      <div className="erp-skel h-20" />
      <div className="erp-skel h-80" />
    </div>
  );
}

function ComponentDetailStrip({ item }) {
  const { subject } = item;
  return (
    <div className="oa-detail">
      <div className="oa-detail__grid">
        {subject.otherComponents.map((comp) => {
          const compPct =
            comp.entered && comp.max > 0 ? Math.round((comp.score / comp.max) * 100) : 0;
          const compBand = comp.entered ? band(compPct) : null;
          const isAtt = comp.rule === 'attendance_slab' || comp.key === 'attendance';

          return (
            <div key={comp.key} className={`oa-detail__tile ${!comp.entered ? 'is-na' : ''}`}>
              <div className="oa-detail__tile-top">
                <span>{comp.label}</span>
                {comp.entered && !comp.absent && (
                  <span className="tabular-nums">{compPct}%</span>
                )}
              </div>
              <div className="oa-detail__tile-val tabular-nums">
                {!comp.entered ? (
                  <span className="oa-muted">Pending</span>
                ) : comp.absent ? (
                  <span className="oa-ab">AB</span>
                ) : (
                  <>
                    <strong>{fmtScore(comp.score)}</strong>
                    <small>/{fmtScore(comp.max)}</small>
                  </>
                )}
              </div>
              <div className="oa-detail__bar" aria-hidden="true">
                <span
                  style={{
                    transform: `scaleX(${comp.entered ? compPct / 100 : 0})`,
                    backgroundColor: compBand ? compBand.color : 'transparent',
                  }}
                />
              </div>
              {isAtt && Number.isFinite(Number(subject.attPct)) && (
                <span className="oa-detail__hint tabular-nums">
                  {subject.attPct}% class attendance
                </span>
              )}
            </div>
          );
        })}
      </div>

      <div className="oa-detail__foot tabular-nums">
        <div className="oa-ledger">
          <span>
            Other CE <strong>{fmtScore(item.allOtherEarned)}/{fmtScore(item.allOtherMax)}</strong>
          </span>
          {subject.calc?.bestMax > 0 && (
            <>
              <span aria-hidden="true">+</span>
              <span>
                Best IA <strong>{fmtScore(subject.calc.best)}/{fmtScore(subject.calc.bestMax)}</strong>
              </span>
            </>
          )}
          {subject.calc && (
            <>
              <span aria-hidden="true">=</span>
              <span>
                CE Total <strong>{fmtScore(subject.calc.total)}/{fmtScore(subject.ceMax)}</strong>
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

export default function OtherAssessmentTab({ loadMarks = loadStudentInternalMarks }) {
  const [state, setState] = useState({ status: 'loading', subjects: [], error: '' });
  const [selectedSem, setSelectedSem] = useState(null);
  const [componentKey, setComponentKey] = useState('all');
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

  const componentSummaries = useMemo(() => {
    const buckets = new Map();
    for (const subject of semesterSubjects) {
      for (const comp of subject.otherComponents) {
        if (!buckets.has(comp.key)) {
          buckets.set(comp.key, {
            key: comp.key,
            label: comp.label,
            shortLabel: shortCompLabel(comp),
            earned: 0,
            max: 0,
            subjectCount: 0,
          });
        }
        const b = buckets.get(comp.key);
        b.subjectCount += 1;
        if (comp.entered) {
          b.earned = round1(b.earned + comp.score);
          b.max = round1(b.max + comp.max);
        }
      }
    }
    return [...buckets.values()]
      .sort((a, b) => compSortWeight(a.key) - compSortWeight(b.key))
      .map((b) => ({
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

  const visibleColumns = useMemo(
    () =>
      effectiveComponent === 'all'
        ? componentSummaries
        : componentSummaries.filter((c) => c.key === effectiveComponent),
    [componentSummaries, effectiveComponent]
  );

  const itemsForComponent = useMemo(() => {
    return semesterSubjects
      .map((subject) => {
        const comps =
          effectiveComponent === 'all'
            ? subject.otherComponents
            : subject.otherComponents.filter((c) => c.key === effectiveComponent);
        if (comps.length === 0) return null;

        const compMap = new Map(subject.otherComponents.map((c) => [c.key, c]));
        const earned = round1(comps.reduce((sum, c) => sum + (c.entered ? c.score : 0), 0));
        const max = round1(comps.reduce((sum, c) => sum + c.max, 0));
        const enteredCount = comps.filter((c) => c.entered).length;
        const pct = max > 0 ? Math.round((earned / max) * 100) : 0;

        const allOtherEarned = round1(
          subject.otherComponents.reduce((sum, c) => sum + (c.entered ? c.score : 0), 0)
        );
        const allOtherMax = round1(subject.otherComponents.reduce((sum, c) => sum + c.max, 0));

        return {
          subject,
          components: comps,
          compMap,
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

  const columnTotals = useMemo(() => {
    const map = new Map();
    for (const col of visibleColumns) {
      let earned = 0;
      let max = 0;
      for (const item of displayedItems) {
        const comp = item.compMap.get(col.key);
        if (!comp) continue;
        max = round1(max + comp.max);
        if (comp.entered) earned = round1(earned + comp.score);
      }
      map.set(col.key, { earned, max, pct: max > 0 ? Math.round((earned / max) * 100) : 0 });
    }
    return map;
  }, [visibleColumns, displayedItems]);

  const summary = useMemo(() => {
    const earned = round1(displayedItems.reduce((sum, item) => sum + item.earned, 0));
    const max = round1(displayedItems.reduce((sum, item) => sum + item.max, 0));
    const enteredSlots = displayedItems.reduce((sum, item) => sum + item.enteredCount, 0);
    const totalSlots = displayedItems.reduce((sum, item) => sum + item.totalCount, 0);
    const ceEarned = round1(displayedItems.reduce((sum, item) => sum + Number(item.subject.calc?.total || 0), 0));
    const ceMax = round1(displayedItems.reduce((sum, item) => sum + Number(item.subject.ceMax || 0), 0));
    const pct = max > 0 ? Math.round((earned / max) * 100) : 0;

    const approvalDates = [
      ...new Set(
        displayedItems
          .map((item) => (item.subject.reviewedAt ? formatShortDate(item.subject.reviewedAt) : null))
          .filter(Boolean)
      ),
    ];

    return {
      earned,
      max,
      enteredSlots,
      totalSlots,
      ceEarned,
      ceMax,
      pct,
      band: band(pct),
      subjectCount: displayedItems.length,
      approvedLabel: approvalDates.length === 1 ? approvalDates[0] : approvalDates.length > 1 ? 'Multiple dates' : null,
    };
  }, [displayedItems]);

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

  const dashOffset = MINI_RING_CIRCUMFERENCE * (1 - Math.min(100, Math.max(0, summary.pct)) / 100);
  const selectedComponentLabel =
    effectiveComponent === 'all'
      ? 'Other CE components'
      : componentSummaries.find((c) => c.key === effectiveComponent)?.label || 'Component';
  const totalCols = visibleColumns.length + 4;
  const animKey = `${selectedSem}-${effectiveComponent}-${effectiveCourse}-${sortBy}`;

  return (
    <div className="oa-body oa-panel-in">
      {/* Single Filter Bar */}
      <div className="ia-filters oa-filters" role="group" aria-label="Other assessment filters">
        <div className="ia-filters__sem">
          <CustomSelect
            label="Semester"
            value={selectedSem}
            options={semesterOptions}
            onChange={(val) => {
              setSelectedSem(val);
              setComponentKey('all');
              setCourse('all');
              setExpandedCodes(new Set());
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
          onChange={(val) => {
            setCourse(val);
            if (val !== 'all') setExpandedCodes(new Set([val]));
          }}
        />
      </div>

      {/* Calm Single-Row Summary */}
      <section className="erp-card oa-summary" aria-label="Other assessment summary">
        <div className="oa-summary__lead">
          <div
            className="oa-ring"
            role="img"
            aria-label={`${selectedComponentLabel}: ${summary.pct}%`}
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
                stroke={summary.band.color}
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray={MINI_RING_CIRCUMFERENCE}
                style={{ '--ring-target': dashOffset, '--ring-full': MINI_RING_CIRCUMFERENCE }}
                className="oa-ring__fill"
              />
            </svg>
            <span className="oa-ring__pct tabular-nums">{summary.pct}%</span>
          </div>

          <div className="oa-summary__text">
            <h2 className="oa-summary__title">
              {selectedComponentLabel}
              <span className="oa-summary__score tabular-nums">
                {fmtScore(summary.earned)}<small>/{fmtScore(summary.max)}</small>
              </span>
            </h2>
            <p className="oa-summary__meta tabular-nums">
              {summary.subjectCount} course{summary.subjectCount === 1 ? '' : 's'}
              {' · '}
              {summary.enteredSlots}/{summary.totalSlots} components
              {summary.approvedLabel ? ` · Approved ${summary.approvedLabel}` : ''}
            </p>
          </div>
        </div>

        <div className="oa-summary__right">
          <span className={`erp-chip erp-chip--${summary.band.key}`}>{summary.band.label}</span>
          {displayedItems.length > 1 && (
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

      {/* Desktop: Clean Monochrome Marksheet Table (Zero Cell Clutter) */}
      <section className="oa-table-card" aria-label="Other assessment marks by subject">
        <div className="oa-table-scroll">
          <table className="oa-table">
            <thead>
              <tr>
                <th scope="col" className="oa-col-subj">Subject</th>
                {visibleColumns.map((col) => (
                  <th key={col.key} scope="col" className="num" title={col.label}>
                    {col.shortLabel}
                  </th>
                ))}
                <th scope="col" className="num">Other CE</th>
                <th scope="col" className="num">CE Total</th>
                <th scope="col" className="oa-col-chev" aria-label="Row details" />
              </tr>
            </thead>
            <tbody key={animKey}>
              {displayedItems.map((item, idx) => {
                const { subject } = item;
                const b = band(item.pct);
                const isOpen =
                  displayedItems.length === 1 || expandedCodes.has(subject.subjectCode);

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
                          {subject.courseType && <span>{subject.courseType}</span>}
                          <span>{subject.hasPractical ? 'Practical' : 'Theory'}</span>
                        </div>
                      </td>

                      {visibleColumns.map((col) => {
                        const comp = item.compMap.get(col.key);
                        if (!comp) {
                          return (
                            <td key={col.key} className="num oa-cell-empty">
                              —
                            </td>
                          );
                        }
                        const isAtt = comp.rule === 'attendance_slab' || comp.key === 'attendance';
                        const isZero = comp.entered && !comp.absent && comp.score === 0;
                        return (
                          <td
                            key={col.key}
                            className="num tabular-nums oa-cell-num"
                            title={
                              isAtt
                                ? `${comp.label} · ${subject.attPct}% class attendance`
                                : comp.label
                            }
                          >
                            {!comp.entered ? (
                              <span className="oa-muted">—</span>
                            ) : comp.absent ? (
                              <span className="oa-ab">AB</span>
                            ) : (
                              <>
                                <span className={isZero ? 'oa-ab' : 'oa-val'}>
                                  {fmtScore(comp.score)}
                                </span>
                                <small>/{fmtScore(comp.max)}</small>
                              </>
                            )}
                          </td>
                        );
                      })}

                      <td className="num tabular-nums oa-cell-other">
                        <div className="oa-cell-other__main">
                          <strong>{fmtScore(item.earned)}</strong>
                          <small>/{fmtScore(item.max)}</small>
                        </div>
                        <div className={`oa-pct-text is-${b.key}`}>{item.pct}%</div>
                      </td>

                      <td className="num tabular-nums oa-cell-ce">
                        {subject.calc ? (
                          <>
                            <div className="oa-cell-ce__main">
                              <strong>{fmtScore(subject.calc.total)}</strong>
                              <small>/{fmtScore(subject.ceMax)}</small>
                            </div>
                            {subject.calc.bestMax > 0 && (
                              <div className="oa-cell-ce__sub">
                                IA {fmtScore(subject.calc.best)}/{fmtScore(subject.calc.bestMax)}
                              </div>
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
                            <ComponentDetailStrip item={item} />
                          </div>
                        </div>
                      </td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
            {displayedItems.length > 1 && (
              <tfoot>
                <tr>
                  <td className="oa-col-subj">Total</td>
                  {visibleColumns.map((col) => {
                    const tot = columnTotals.get(col.key);
                    return (
                      <td key={col.key} className="num tabular-nums" title={tot ? `${tot.pct}%` : undefined}>
                        {tot && tot.max > 0 ? (
                          <>
                            <strong>{fmtScore(tot.earned)}</strong>
                            <small>/{fmtScore(tot.max)}</small>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                    );
                  })}
                  <td className="num tabular-nums">
                    <div className="oa-cell-other__main">
                      <strong>{fmtScore(summary.earned)}</strong>
                      <small>/{fmtScore(summary.max)}</small>
                    </div>
                    <div className={`oa-pct-text is-${summary.band.key}`}>{summary.pct}%</div>
                  </td>
                  <td className="num tabular-nums">
                    {summary.ceMax > 0 ? (
                      <div className="oa-cell-ce__main">
                        <strong>{fmtScore(summary.ceEarned)}</strong>
                        <small>/{fmtScore(summary.ceMax)}</small>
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
        Click any row for component percentages, class attendance, and approval date.
      </p>

      {/* Mobile: Compact Clean Cards (< 900px) */}
      <div className="oa-mobile-cards" aria-label="Other assessment marks by subject">
        {displayedItems.map((item, idx) => {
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
                    {subject.courseType && <span>{subject.courseType}</span>}
                    <span>{subject.hasPractical ? 'Practical' : 'Theory'}</span>
                  </div>
                </div>
                <div className="oa-mcard__score tabular-nums">
                  <strong>{fmtScore(item.earned)}/{fmtScore(item.max)}</strong>
                  <span className={`oa-pct-text is-${b.key}`}>{item.pct}%</span>
                </div>
              </header>

              <div className="oa-mcard__grid">
                {item.components.map((comp) => (
                  <div key={comp.key} className="oa-mcard__cell">
                    <span>{shortCompLabel(comp)}</span>
                    <strong className="tabular-nums">
                      {!comp.entered
                        ? '—'
                        : comp.absent
                          ? 'AB'
                          : `${fmtScore(comp.score)}/${fmtScore(comp.max)}`}
                    </strong>
                  </div>
                ))}
              </div>

              <footer className="oa-mcard__foot tabular-nums">
                <span>
                  CE Total <strong>{fmtScore(subject.calc?.total)}/{fmtScore(subject.ceMax)}</strong>
                  {subject.calc?.bestMax > 0
                    ? ` (IA ${fmtScore(subject.calc.best)}/${fmtScore(subject.calc.bestMax)})`
                    : ''}
                </span>
                {subject.reviewedAt && <span>{formatShortDate(subject.reviewedAt)}</span>}
              </footer>
            </article>
          );
        })}
      </div>
    </div>
  );
}
