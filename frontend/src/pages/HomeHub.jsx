import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { defaultLoadHub } from '../modules/registry';
import CustomSelect from '../shared/CustomSelect';
import Icon from '../shared/icons';
import './HomeHub.css';

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'ready', label: 'Active' },
];

function HubSkeleton() {
  return (
    <div className="erp-page grid gap-4" aria-busy="true" aria-label="Loading student hub">
      <div className="erp-skel h-8 w-52" />
      <div className="erp-skel h-9 w-full max-w-md" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="erp-skel h-36" />
        <div className="erp-skel h-36" />
      </div>
    </div>
  );
}

export default function HomeHub({ onOpenModel, loadHub = defaultLoadHub }) {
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
      <div className="erp-page max-w-lg">
        <div
          role="alert"
          className="p-6 rounded-[var(--radius-card)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-center grid justify-items-center gap-3"
        >
          <h2 className="text-[16px] font-semibold text-[var(--ink-primary)] m-0">
            Couldn&apos;t load your portal
          </h2>
          <p className="text-[13px] text-[var(--ink-secondary)] m-0">{state.error}</p>
          <button
            type="button"
            onClick={fetchHub}
            className="min-h-[44px] sm:min-h-[36px] sm:h-9 px-4 rounded-[var(--radius-control)] bg-[var(--accent)] text-[var(--accent-on)] text-[13px] font-semibold border-0 cursor-pointer hover:bg-[var(--accent-hover)] transition-colors"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  const showCategoryTabs = categories.length > 2;

  return (
    <section className="erp-page grid gap-4" aria-labelledby="hub-heading">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1
            id="hub-heading"
            className="text-[24px] font-semibold tracking-tight leading-tight text-[var(--ink-primary)] m-0"
          >
            Student Workspace
          </h1>
          <span className="text-[13px] text-[var(--ink-muted)]">
            {state.payload?.context?.term || 'Academic Year 2025–26'}
          </span>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-56">
            <label htmlFor={searchId} className="visually-hidden">
              Search modules
            </label>
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)] pointer-events-none">
              <Icon name="search" size={15} />
            </span>
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search modules…"
              className="w-full min-h-[44px] sm:min-h-[36px] sm:h-9 pl-9 pr-3 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)] text-[13px] placeholder:text-[var(--ink-muted)] transition-colors hover:border-[var(--border-strong)]"
            />
          </div>

          <CustomSelect
            label="Filter by status"
            inlineLabel
            value={statusFilter}
            options={STATUS_OPTIONS}
            onChange={setStatusFilter}
            className="sm:w-36"
          />
        </div>
      </header>

      {showCategoryTabs && (
        <div className="flex items-center gap-1 border-b border-[var(--border-subtle)] overflow-x-auto" role="tablist" aria-label="Module categories">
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
              className={`min-h-[44px] sm:min-h-[36px] px-3 border-0 border-b-2 bg-transparent text-[13px] whitespace-nowrap cursor-pointer transition-colors ${
                category === cat
                  ? 'border-[var(--accent)] text-[var(--ink-primary)] font-semibold'
                  : 'border-transparent text-[var(--ink-secondary)] font-medium hover:text-[var(--ink-primary)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="p-8 rounded-[var(--radius-card)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-center grid justify-items-center gap-2">
          <h2 className="text-[15px] font-semibold text-[var(--ink-primary)] m-0">
            No matching modules
          </h2>
          <p className="text-[13px] text-[var(--ink-secondary)] m-0">
            Clear your search or reset filters to see all modules.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="min-h-[44px] sm:min-h-[36px] sm:h-9 px-4 mt-1 rounded-[var(--radius-control)] bg-[var(--accent)] text-[var(--accent-on)] text-[13px] font-semibold border-0 cursor-pointer hover:bg-[var(--accent-hover)] transition-colors"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="hub-launcher-grid">
          {filtered.map((mod) => {
            const isReady = mod.status === 'ready';
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => onOpenModel(mod.id)}
                className="hub-tile group text-left"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-[var(--radius-control)] bg-[var(--accent-soft)] text-[var(--accent)] grid place-items-center shrink-0">
                      <Icon name={mod.icon} size={17} />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-[16px] font-semibold text-[var(--ink-primary)] m-0 leading-snug truncate">
                        {mod.title}
                      </h2>
                      <span className="text-[12px] text-[var(--ink-muted)]">
                        {mod.category}
                      </span>
                    </div>
                  </div>
                  <span className="text-[var(--ink-muted)] group-hover:text-[var(--accent)] transition-colors shrink-0 pt-1">
                    <Icon name="arrowRight" size={16} />
                  </span>
                </div>

                <p className="text-[13px] text-[var(--ink-secondary)] m-0 mt-3 leading-snug">
                  {mod.description}
                </p>

                <div className="mt-4 pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--ink-primary)] tabular-nums truncate">
                    {mod.liveSummary || 'Ready'}
                  </span>
                  <span className={`text-[12px] font-semibold shrink-0 ${isReady ? 'text-[var(--safe-fg)]' : 'text-[var(--ink-muted)]'}`}>
                    {isReady ? 'Active' : 'Planned'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
