import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loadHodAssignmentMeta, loadHodAssignments } from '../../lib/hodApi';
import { termFromSemester } from '../../lib/termUtils';
import CustomSelect from '../../shared/CustomSelect';
import Icon from '../../shared/icons';
import HodPageHeader from './HodPageHeader';
import './hod.css';

function initials(name = '') {
  return String(name)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

export default function SubjectsOverview() {
  const navigate = useNavigate();
  const searchId = useId();

  const [state, setState] = useState({
    status: 'loading',
    subjects: [],
    allocations: [],
    programs: [],
    activeTerm: null,
    error: '',
  });

  const [query, setQuery] = useState('');
  const [termFilter, setTermFilter] = useState('all');
  const [semesterFilter, setSemesterFilter] = useState('all');
  const [allocFilter, setAllocFilter] = useState('all');

  const loadData = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setState((prev) => ({ ...prev, status: prev.subjects.length ? 'ready' : 'loading', error: '' }));
    }
    try {
      const [meta, activeAllocations] = await Promise.all([
        loadHodAssignmentMeta(),
        loadHodAssignments({ status: 'ACTIVE', sort: 'semester', order: 'asc' }),
      ]);
      setState({
        status: 'ready',
        subjects: meta.subjects || [],
        allocations: activeAllocations || [],
        programs: meta.programs || [],
        activeTerm: meta.activeTerm || null,
        error: '',
      });
    } catch (err) {
      setState((prev) => ({
        ...prev,
        status: 'error',
        error: err?.message || 'Unable to load subjects and live allocations.',
      }));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) loadData();
    });
    return () => {
      cancelled = true;
    };
  }, [loadData]);

  const allocationsBySubject = useMemo(() => {
    const map = new Map();
    for (const alloc of state.allocations) {
      const key = Number(alloc.subjectId);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(alloc);
    }
    return map;
  }, [state.allocations]);

  const enrichedSubjects = useMemo(() => {
    return state.subjects.map((sub) => {
      const liveAllocs = allocationsBySubject.get(Number(sub.id)) || [];
      const termType = termFromSemester(sub.semester);
      const hasPrimary = liveAllocs.some((a) => a.role !== 'CO_TEACHER');
      return {
        ...sub,
        termType,
        termLabel: termType === 'ODD' ? 'Odd term' : termType === 'EVEN' ? 'Even term' : 'Term',
        liveAllocs,
        hasPrimary,
        isAllocated: liveAllocs.length > 0,
      };
    });
  }, [state.subjects, allocationsBySubject]);

  const summary = useMemo(() => {
    const total = enrichedSubjects.length;
    const allocated = enrichedSubjects.filter((s) => s.isAllocated).length;
    const unallocated = total - allocated;
    const activeAssignments = state.allocations.length;
    return { total, allocated, unallocated, activeAssignments };
  }, [enrichedSubjects, state.allocations]);

  const semesterOptions = useMemo(() => {
    const sems = [...new Set(enrichedSubjects.map((s) => Number(s.semester)).filter(Boolean))].sort(
      (a, b) => a - b
    );
    return [
      { value: 'all', label: 'All semesters' },
      ...sems.map((n) => ({ value: String(n), label: `Semester ${n}` })),
    ];
  }, [enrichedSubjects]);

  const filteredSubjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enrichedSubjects.filter((sub) => {
      if (termFilter !== 'all' && sub.termType !== termFilter) return false;
      if (semesterFilter !== 'all' && String(sub.semester) !== semesterFilter) return false;
      if (allocFilter === 'allocated' && !sub.isAllocated) return false;
      if (allocFilter === 'unallocated' && sub.isAllocated) return false;
      if (q) {
        const facultyText = sub.liveAllocs
          .map((a) => `${a.facultyName} ${a.facultyCode || ''} ${a.divisionName || ''} ${a.roomCode || ''}`)
          .join(' ');
        const haystack = `${sub.code} ${sub.name} ${sub.programName || ''} ${sub.courseType || ''} ${facultyText}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedSubjects, query, termFilter, semesterFilter, allocFilter]);

  const handleKpiClick = (target) => {
    setAllocFilter((prev) => (prev === target ? 'all' : target));
  };

  return (
    <div className="erp-page hod-page">
      <HodPageHeader
        eyebrow="Curriculum & staffing"
        title="Subjects & Live Allocations"
        description={
          state.activeTerm
            ? `Active term: ${state.activeTerm.academicYearLabel || ''} · ${state.activeTerm.termLabel}. See every subject and who is actively assigned right now.`
            : 'See every department subject and who is actively assigned right now.'
        }
        actions={
          <div className="hod-sub-actions">
            <button
              type="button"
              className="erp-btn erp-btn--secondary"
              onClick={() => loadData({ silent: true })}
            >
              <span>Refresh</span>
            </button>
            <button
              type="button"
              className="erp-btn erp-btn--primary"
              onClick={() => navigate('/hod/assignments')}
            >
              <Icon name="layers" size={15} />
              <span>Manage Assignments</span>
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3" role="group" aria-label="Filter subjects by allocation status">
        <button
          type="button"
          onClick={() => handleKpiClick('all')}
          aria-pressed={allocFilter === 'all'}
          className={`erp-card hod-mv-kpi hod-mv-kpi--btn ${allocFilter === 'all' ? 'is-selected' : ''}`}
        >
          <span className="hod-mv-kpi__label">Total subjects</span>
          <div className="hod-mv-kpi__val tabular-nums">{summary.total}</div>
          <span className="hod-mv-kpi__hint">Curriculum</span>
        </button>

        <button
          type="button"
          onClick={() => handleKpiClick('allocated')}
          aria-pressed={allocFilter === 'allocated'}
          className={`erp-card hod-mv-kpi hod-mv-kpi--btn ${summary.allocated > 0 ? 'is-safe' : ''} ${
            allocFilter === 'allocated' ? 'is-selected' : ''
          }`}
        >
          <span className="hod-mv-kpi__label">Allocated</span>
          <div className="hod-mv-kpi__val tabular-nums">{summary.allocated}</div>
          <span className="hod-mv-kpi__hint">Active faculty</span>
        </button>

        <button
          type="button"
          onClick={() => handleKpiClick('unallocated')}
          aria-pressed={allocFilter === 'unallocated'}
          className={`erp-card hod-mv-kpi hod-mv-kpi--btn ${summary.unallocated > 0 ? 'is-warn' : ''} ${
            allocFilter === 'unallocated' ? 'is-selected' : ''
          }`}
        >
          <span className="hod-mv-kpi__label">Unallocated</span>
          <div className="hod-mv-kpi__val tabular-nums">{summary.unallocated}</div>
          <span className="hod-mv-kpi__hint">Needs faculty</span>
        </button>

        <div className="erp-card hod-mv-kpi">
          <span className="hod-mv-kpi__label">Live seats</span>
          <div className="hod-mv-kpi__val tabular-nums">{summary.activeAssignments}</div>
          <span className="hod-mv-kpi__hint">Assignments</span>
        </div>
      </div>

      <section className="erp-card grid gap-4" aria-label="Department subjects and live allocations">
        <div className="hod-sub-filters">
          <label className="hod-search" htmlFor={searchId}>
            <Icon name="search" size={16} />
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search subject, code, faculty, division, room…"
            />
          </label>
          <CustomSelect
            label="Term"
            inlineLabel
            value={termFilter}
            options={[
              { value: 'all', label: 'All terms' },
              { value: 'ODD', label: 'Odd term' },
              { value: 'EVEN', label: 'Even term' },
            ]}
            onChange={setTermFilter}
          />
          <CustomSelect
            label="Semester"
            inlineLabel
            value={semesterFilter}
            options={semesterOptions}
            onChange={setSemesterFilter}
          />
          <div className="hod-sub-filters__full">
            <CustomSelect
              label="Allocation"
              inlineLabel
              value={allocFilter}
              options={[
                { value: 'all', label: 'All subjects' },
                { value: 'allocated', label: 'Allocated only' },
                { value: 'unallocated', label: 'Unallocated only' },
              ]}
              onChange={setAllocFilter}
            />
          </div>
        </div>

        {state.status === 'loading' ? (
          <div className="grid gap-3" aria-busy="true" aria-label="Loading subjects">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="erp-skel h-16 w-full rounded-[var(--radius-control)]" />
            ))}
          </div>
        ) : state.status === 'error' ? (
          <div className="text-center py-8" role="alert">
            <p className="text-[var(--bad-fg)]">{state.error}</p>
            <button type="button" className="erp-btn erp-btn--primary mt-2" onClick={() => loadData()}>
              Retry
            </button>
          </div>
        ) : filteredSubjects.length === 0 ? (
          <div className="hod-empty">
            <span className="hod-empty__icon" aria-hidden="true">
              <Icon name="book" size={20} />
            </span>
            <p className="hod-empty__title">No subjects match your filters</p>
            <p className="hod-empty__detail">
              Try clearing search or switching term, semester, or allocation filters.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop table (>= 768px) */}
            <div className="hod-table-wrap hod-sub-desktop">
              <table className="hod-table">
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th>Program / Sem</th>
                    <th>Live Allocated Faculty</th>
                    <th className="num">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSubjects.map((sub) => (
                    <tr key={sub.id}>
                      <td>
                        <div className="erp-primary-cell">{sub.name}</div>
                        <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[12px] text-[var(--ink-muted)]">
                          <span className="hod-mono">{sub.code}</span>
                          {sub.courseType ? <span>{sub.courseType}</span> : null}
                          <span>{sub.hasPractical ? 'Practical' : 'Theory'}</span>
                          {sub.credits ? <span className="tabular-nums">{sub.credits} cr</span> : null}
                        </div>
                      </td>
                      <td className="tabular-nums whitespace-nowrap">
                        <div className="text-[var(--ink-primary)] font-medium">
                          {sub.programName} · Sem {sub.semester}
                        </div>
                        <div className="text-[12px] text-[var(--ink-muted)]">
                          {sub.termLabel}
                          {sub.admissionBatch ? ` · Batch ${sub.admissionBatch}` : ''}
                        </div>
                      </td>
                      <td>
                        {sub.liveAllocs.length === 0 ? (
                          <span className="hod-status is-warn">
                            <span className="erp-dot erp-dot--warn" aria-hidden="true" />
                            Unallocated
                          </span>
                        ) : (
                          <div className="hod-live-alloc-list">
                            {sub.liveAllocs.map((alloc) => (
                              <div key={alloc.id} className="hod-live-alloc-chip">
                                <span className="hod-live-alloc-avatar" aria-hidden="true">
                                  {initials(alloc.facultyName)}
                                </span>
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="hod-live-alloc-name">{alloc.facultyName}</span>
                                    {alloc.facultyCode ? (
                                      <span className="hod-mono text-[11px] text-[var(--ink-muted)]">
                                        {alloc.facultyCode}
                                      </span>
                                    ) : null}
                                    <span
                                      className={`hod-status ${
                                        alloc.role === 'CO_TEACHER' ? 'is-neutral' : 'is-info'
                                      }`}
                                    >
                                      {alloc.role === 'CO_TEACHER' ? 'Co' : 'Primary'}
                                    </span>
                                  </div>
                                  <div className="hod-live-alloc-meta tabular-nums">
                                    <span>Div {alloc.divisionName}</span>
                                    {alloc.teachingGroupCode ? (
                                      <span className="hod-mono">{alloc.teachingGroupCode}</span>
                                    ) : null}
                                    {alloc.roomCode ? (
                                      <span className="hod-mono">Rm {alloc.roomCode}</span>
                                    ) : null}
                                    <span>{alloc.weeklyHours} hrs/wk</span>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="num">
                        <button
                          type="button"
                          className={`erp-btn ${sub.isAllocated ? 'erp-btn--secondary' : 'erp-btn--primary'}`}
                          onClick={() => navigate('/hod/assignments')}
                        >
                          <span>{sub.isAllocated ? 'Manage' : 'Assign'}</span>
                          <Icon name="arrowRight" size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Native mobile cards (< 768px, zero horizontal scroll) */}
            <div className="hod-sub-mcards">
              {filteredSubjects.map((sub) => (
                <article key={sub.id} className="hod-sub-mcard">
                  <div className="hod-sub-mcard__head">
                    <div className="min-w-0">
                      <h3 className="hod-sub-mcard__title">{sub.name}</h3>
                      <div className="hod-sub-mcard__meta tabular-nums">
                        <span className="hod-mono">{sub.code}</span>
                        <span>Sem {sub.semester} · {sub.termLabel}</span>
                        {sub.credits ? <span>{sub.credits} cr</span> : null}
                      </div>
                    </div>
                    <span className={`hod-status shrink-0 ${sub.isAllocated ? 'is-safe' : 'is-warn'}`}>
                      {sub.isAllocated ? 'Live' : 'Open'}
                    </span>
                  </div>

                  {sub.liveAllocs.length > 0 ? (
                    <div className="hod-live-alloc-list">
                      {sub.liveAllocs.map((alloc) => (
                        <div key={alloc.id} className="hod-live-alloc-chip w-full">
                          <span className="hod-live-alloc-avatar" aria-hidden="true">
                            {initials(alloc.facultyName)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="hod-live-alloc-name truncate">{alloc.facultyName}</span>
                              <span
                                className={`hod-status ${
                                  alloc.role === 'CO_TEACHER' ? 'is-neutral' : 'is-info'
                                }`}
                              >
                                {alloc.role === 'CO_TEACHER' ? 'Co' : 'Primary'}
                              </span>
                            </div>
                            <div className="hod-live-alloc-meta tabular-nums">
                              <span>Div {alloc.divisionName}</span>
                              {alloc.teachingGroupCode ? (
                                <span className="hod-mono">{alloc.teachingGroupCode}</span>
                              ) : null}
                              {alloc.roomCode ? (
                                <span className="hod-mono">Rm {alloc.roomCode}</span>
                              ) : null}
                              <span>{alloc.weeklyHours} hrs/wk</span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <div className="hod-sub-mcard__foot">
                    <span className="text-[12px] text-[var(--ink-muted)] tabular-nums">
                      {sub.programName}
                      {sub.admissionBatch ? ` · Batch ${sub.admissionBatch}` : ''}
                    </span>
                    <button
                      type="button"
                      className={`erp-btn ${sub.isAllocated ? 'erp-btn--secondary' : 'erp-btn--primary'}`}
                      onClick={() => navigate('/hod/assignments')}
                    >
                      <span>{sub.isAllocated ? 'Manage' : 'Assign'}</span>
                      <Icon name="arrowRight" size={14} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
