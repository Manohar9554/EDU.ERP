import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { STUDENT_PROFILE } from '../data/studentProfile';
import { defaultLoadHub } from '../modules/registry';
import CustomSelect from '../shared/CustomSelect';
import Icon from '../shared/icons';
import './StudentDashboard.css';

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'ready', label: 'Active' },
];

function getGreeting(hour = new Date().getHours()) {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function HubSkeleton() {
  return (
    <div className="erp-page" aria-busy="true" aria-label="Loading student dashboard">
      <div className="erp-page-header">
        <div className="erp-page-header__title-group">
          <div className="erp-skel h-[34px] w-64 rounded-[var(--radius-chip)]" />
          <div className="erp-skel h-[20px] w-40 rounded-[var(--radius-chip)]" />
        </div>
      </div>

      <div className="hub-launcher-grid">
        {[0, 1].map((slot) => (
          <div key={slot} className="hub-skel-card erp-card" aria-hidden="true">
            <div className="hub-tile__top">
              <div className="flex items-center gap-3">
                <div className="erp-skel w-11 h-11 rounded-[var(--radius-control)]" />
                <div className="erp-skel h-5 w-28 rounded-[var(--radius-chip)]" />
              </div>
              <div className="erp-skel w-4 h-4 rounded-[var(--radius-chip)]" />
            </div>
            <div className="hub-skel-card__metric">
              <div className="erp-skel h-11 w-24 rounded-[var(--radius-chip)]" />
              <div className="erp-skel h-4 w-36 rounded-[var(--radius-chip)]" />
            </div>
            <div className="hub-tile__footer">
              <div className="erp-skel h-4 w-56 rounded-[var(--radius-chip)]" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function StudentDashboard({ onOpenModel, loadHub = defaultLoadHub }) {
  const [state, setState] = useState({ status: 'loading', payload: null, error: '' });
  const [category, setCategory] = useState('All');
  const [statusFilter, setStatusFilter] = useState('all');
  const [query, setQuery] = useState('');

  const searchId = useId();
  const tabRefs = useRef([]);

  const fetchHub = useCallback(async () => {
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    try {
      const payload = await loadHub();
      setState({
        status: payload?.models?.length ? 'ready' : 'empty',
        payload,
        error: '',
      });
    } catch (e) {
      setState({
        status: 'error',
        payload: null,
        error: e?.message || 'Unable to load portal modules right now.',
      });
    }
  }, [loadHub]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) fetchHub();
    });
    return () => {
      cancelled = true;
    };
  }, [fetchHub]);

  const models = useMemo(() => state.payload?.models || [], [state.payload]);

  const categories = useMemo(
    () => ['All', ...new Set(models.map((m) => m.category))],
    [models]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return models.filter((m) => {
      if (category !== 'All' && m.category !== category) return false;
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        (m.liveSummary || '').toLowerCase().includes(q)
      );
    });
  }, [models, category, statusFilter, query]);

  const onTabKeyDown = (e, index) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    const next = (index + dir + categories.length) % categories.length;
    setCategory(categories[next]);
    tabRefs.current[next]?.focus();
  };

  const resetFilters = () => {
    setCategory('All');
    setStatusFilter('all');
    setQuery('');
  };

  if (state.status === 'loading') return <HubSkeleton />;

  if (state.status === 'error') {
    return (
      <div className="erp-page">
        <div role="alert" className="erp-card hub-empty">
          <span className="hub-empty__icon is-bad">
            <Icon name="warn" size={20} />
          </span>
          <h2 className="erp-section-title">Couldn&apos;t load your portal</h2>
          <p className="text-[14px] leading-[22px] text-[var(--ink-secondary)] m-0 max-w-md">
            {state.error}
          </p>
          <button
            type="button"
            onClick={fetchHub}
            className="erp-btn erp-btn--primary"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  const showDiscoveryControls = models.length >= 6;
  const showCategoryTabs = showDiscoveryControls && categories.length > 2;
  const readyModels = filtered.filter((m) => m.status === 'ready');
  const plannedModels = filtered.filter((m) => m.status !== 'ready');
  const student = state.payload?.student;
  const studentName = student?.name || STUDENT_PROFILE.name;
  const studentMeta = [
    student?.programName || STUDENT_PROFILE.program,
    student?.semester ? `Semester ${student.semester}` : STUDENT_PROFILE.semester,
  ]
    .filter(Boolean)
    .join(' · ');
  const greeting = getGreeting();

  return (
    <section className="erp-page" aria-labelledby="hub-heading">
      <div className="hub-welcome">
        <div className="hub-welcome__copy">
          <p className="hub-welcome__eyebrow">
            <span className="erp-dot erp-dot--info" aria-hidden="true" />
            Student workspace
          </p>
          <h1 id="hub-heading" className="hub-welcome__title">
            {greeting}, {studentName}
          </h1>
          <p className="hub-welcome__meta">{studentMeta}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {student?.rollNumber && (
            <span className="erp-chip erp-chip--accent tabular-nums">
              <span className="erp-dot erp-dot--safe" aria-hidden="true" />
              {student.rollNumber}
            </span>
          )}
          {showDiscoveryControls ? (
            <div className="hub-controls">
              <div className="hub-search">
                <label htmlFor={searchId} className="visually-hidden">
                  Search modules
                </label>
                <span className="hub-search__icon">
                  <Icon name="search" size={16} />
                </span>
                <input
                  id={searchId}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search modules…"
                  className="hub-search__input"
                />
              </div>

              <CustomSelect
                label="Filter by status"
                inlineLabel
                value={statusFilter}
                options={STATUS_OPTIONS}
                onChange={setStatusFilter}
                className="hub-status-select"
              />
            </div>
          ) : null}
        </div>
      </div>

      {showCategoryTabs && (
        <div
          className="erp-tabs"
          role="tablist"
          aria-label="Module categories"
        >
          {categories.map((cat, index) => (
            <button
              key={cat}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              type="button"
              role="tab"
              aria-selected={category === cat}
              tabIndex={category === cat ? 0 : -1}
              onClick={() => setCategory(cat)}
              onKeyDown={(e) => onTabKeyDown(e, index)}
              className={`erp-tab ${category === cat ? 'is-active' : ''}`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="erp-card hub-empty">
          <span className="hub-empty__icon">
            <Icon name="layers" size={20} />
          </span>
          <h2 className="erp-section-title">No matching modules</h2>
          <p className="text-[14px] leading-[22px] text-[var(--ink-secondary)] m-0">
            {showDiscoveryControls
              ? 'Clear your search or reset filters to see all modules.'
              : 'Modules assigned to your program will appear here once active.'}
          </p>
          {showDiscoveryControls && (
            <button
              type="button"
              onClick={resetFilters}
              className="erp-btn erp-btn--primary"
            >
              Reset filters
            </button>
          )}
        </div>
      ) : (
        <>
          {readyModels.length > 0 && (
            <div className="hub-launcher-grid">
              {readyModels.map((mod) => {
                const hi = mod.highlight;
                const tone = hi?.tone || mod.tone || 'safe';
                const cardAccent =
                  mod.id === 'exam-results'
                    ? 'is-indigo'
                    : mod.id === 'attendance'
                      ? tone === 'bad'
                        ? 'is-bad'
                        : 'is-safe'
                      : '';

                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => onOpenModel(mod.id)}
                    className={`hub-tile text-left ${cardAccent}`.trim()}
                  >
                    <div className="hub-tile__top">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="hub-tile__icon">
                          <Icon name={mod.icon} size={20} />
                        </span>
                        <h2 className="hub-tile__title truncate">{mod.title}</h2>
                      </div>
                      <span className="hub-tile__arrow" aria-hidden="true">
                        <Icon name="arrowRight" size={16} />
                      </span>
                    </div>

                    {hi && (
                      <div className="hub-tile__hero">
                        <div className="hub-tile__metric-row">
                          <span className="hub-tile__value tabular-nums">{hi.value}</span>
                          {hi.status && (
                            <span className={`hub-tile__status is-${tone}`}>
                              <span className="hub-tile__status-dot" aria-hidden="true" />
                              <span>{hi.status}</span>
                            </span>
                          )}
                        </div>
                        <div className="hub-tile__label-row tabular-nums">
                          <span>{hi.label}</span>
                          {hi.secondary && (
                            <span className="hub-tile__secondary">{hi.secondary}</span>
                          )}
                        </div>
                      </div>
                    )}

                    {mod.liveSummary && (
                      <p className="hub-tile__footer tabular-nums">{mod.liveSummary}</p>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {plannedModels.length > 0 && (
            <section className="hub-soon" aria-labelledby="hub-soon-title">
              <h2 id="hub-soon-title" className="hub-soon__heading">
                Coming soon
              </h2>
              <div className="hub-soon__row">
                {plannedModels.map((mod) => (
                  <div key={mod.id} className="hub-soon__item">
                    <span className="hub-soon__icon" aria-hidden="true">
                      <Icon name={mod.icon} size={18} />
                    </span>
                    <div className="grid gap-1 min-w-0">
                      <span className="hub-soon__title truncate">{mod.title}</span>
                      <span className="hub-soon__desc truncate">{mod.description}</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </section>
  );
}
