import { useCallback, useEffect, useId, useState } from 'react';
import { loadHodDashboard } from '../../lib/hodApi';
import Icon from '../../shared/icons';
import './hod.css';

const KPI_CARDS = [
  { key: 'students', label: 'Students', icon: 'users', suffix: 'enrolled' },
  { key: 'faculty', label: 'Faculty', icon: 'users', suffix: 'in department' },
  { key: 'attendance', label: 'Attendance', icon: 'trendUp', suffix: '% recorded' },
  { key: 'subjects', label: 'Subjects', icon: 'book', suffix: 'in curriculum' },
];

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function Skeleton() {
  return (
    <div className="erp-page" aria-busy="true" aria-label="Loading HOD dashboard">
      <div className="erp-page-header">
        <div className="erp-page-header__title-group">
          <div className="erp-skel h-[34px] w-64 rounded-[var(--radius-chip)]" />
          <div className="erp-skel h-[20px] w-48 rounded-[var(--radius-chip)]" />
        </div>
      </div>
      <div className="hod-kpi-grid">
        {KPI_CARDS.map((card) => (
          <div key={card.key} className="erp-card grid gap-2">
            <div className="erp-skel h-4 w-20 rounded-[var(--radius-chip)]" />
            <div className="erp-skel h-9 w-16 rounded-[var(--radius-chip)]" />
          </div>
        ))}
      </div>
    </div>
  );
}

function EmptyState({ title, detail, icon = 'checkCircle' }) {
  return (
    <div className="hod-empty">
      <span className="hod-empty__icon" aria-hidden="true">
        <Icon name={icon} size={20} />
      </span>
      <p className="hod-empty__title">{title}</p>
      <p className="hod-empty__detail">{detail}</p>
    </div>
  );
}

export default function HodDashboard() {
  const [state, setState] = useState({ status: 'loading', data: null, error: '' });
  const headingId = useId();

  const fetchDashboard = useCallback(async () => {
    setState((prev) => ({ ...prev, status: 'loading', error: '' }));
    try {
      const data = await loadHodDashboard();
      setState({ status: 'ready', data, error: '' });
    } catch (err) {
      setState({
        status: 'error',
        data: null,
        error: err?.message || 'Unable to load the department dashboard right now.',
      });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) fetchDashboard();
    });
    return () => {
      cancelled = true;
    };
  }, [fetchDashboard]);

  if (state.status === 'loading') return <Skeleton />;

  if (state.status === 'error') {
    return (
      <div className="erp-page">
        <div className="erp-card max-w-xl mx-auto my-10 grid justify-items-center gap-3 p-8 text-center">
          <span className="w-11 h-11 rounded-[var(--radius-chip)] bg-[var(--bad-bg)] text-[var(--bad-fg)] grid place-items-center">
            <Icon name="warn" size={20} />
          </span>
          <h1 className="erp-section-title m-0">Dashboard unavailable</h1>
          <p className="text-[13px] leading-[20px] text-[var(--ink-secondary)] m-0">{state.error}</p>
          <button
            type="button"
            onClick={fetchDashboard}
            className="min-h-[40px] px-4 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[13px] font-semibold text-[var(--ink-primary)] cursor-pointer"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  const data = state.data || {};
  const department = data.department;
  const stats = data.stats || {};
  const attention = data.attention || [];
  const activity = data.activity || [];

  return (
    <div className="erp-page">
      <header className="erp-page-header">
        <div className="erp-page-header__title-group">
          <h1 id={headingId} className="erp-page-title">
            Head of Department Dashboard
          </h1>
          <p className="erp-page-meta">
            {department ? `${department.code} · ${department.name}` : 'No department assigned'}
          </p>
        </div>
      </header>

      {!department ? (
        <div className="erp-card">
          <EmptyState
            title="No department is linked to this account"
            detail="Ask a Super Admin to assign this HOD account to a department before using the workspace."
            icon="building"
          />
        </div>
      ) : (
        <div className="grid gap-6">
          <section aria-label="Department key metrics" className="hod-kpi-grid">
            {KPI_CARDS.map((card) => (
              <div key={card.key} className="erp-card hod-kpi">
                <div className="flex items-center gap-2">
                  <Icon name={card.icon} size={16} />
                  <span className="hod-kpi__label">{card.label}</span>
                </div>
                <span className="hod-kpi__val">
                  {stats[card.key] ?? 0}
                  {card.key === 'attendance' ? '%' : ''}
                </span>
                <span className="hod-kpi__sub">{card.suffix}</span>
              </div>
            ))}
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="erp-card grid gap-4" aria-labelledby="hod-attention-title">
              <div>
                <h2 id="hod-attention-title" className="erp-card-title">
                  Needs Attention
                </h2>
                <p className="text-[13px] leading-[20px] text-[var(--ink-secondary)] m-0">
                  Items generated from current department data.
                </p>
              </div>
              {attention.length === 0 ? (
                <EmptyState
                  title="Nothing needs attention"
                  detail="Attendance and workload are currently within configured thresholds."
                />
              ) : (
                <div className="hod-list">
                  {attention.map((item) => (
                    <div key={item.id} className="hod-item">
                      <span
                        className={`hod-item__icon ${item.severity === 'warn' ? 'is-warn' : ''}`}
                        aria-hidden="true"
                      >
                        <Icon name={item.severity === 'warn' ? 'warn' : 'clock'} size={18} />
                      </span>
                      <div className="min-w-0">
                        <p className="hod-item__title">{item.title}</p>
                        <p className="hod-item__detail">{item.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="erp-card grid gap-4" aria-labelledby="hod-activity-title">
              <div>
                <h2 id="hod-activity-title" className="erp-card-title">
                  Activity Log
                </h2>
                <p className="text-[13px] leading-[20px] text-[var(--ink-secondary)] m-0">
                  Recent audited changes in this department.
                </p>
              </div>
              {activity.length === 0 ? (
                <EmptyState
                  title="No activity recorded yet"
                  detail="HOD actions and department changes will appear here as modules are used."
                  icon="clock"
                />
              ) : (
                <div className="hod-list">
                  {activity.map((item) => (
                    <div key={item.id} className="hod-item">
                      <span className="hod-item__icon" aria-hidden="true">
                        <Icon name="shield" size={18} />
                      </span>
                      <div className="min-w-0">
                        <p className="hod-item__title">{item.action.replaceAll('_', ' ')}</p>
                        <p className="hod-item__detail">
                          {item.entityType}
                          {item.entityId ? ` · #${item.entityId}` : ''} by {item.actor}
                        </p>
                        <p className="hod-item__meta">{formatDate(item.createdAt)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
