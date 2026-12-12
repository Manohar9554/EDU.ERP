import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/authUtils';
import { loadHodDashboard } from '../../lib/hodApi';
import Icon from '../../shared/icons';
import HodPageHeader from './HodPageHeader';
import './hod.css';

const KPI_CARDS = [
  { key: 'students', label: 'Students', icon: 'users', meta: 'enrolled in the department' },
  { key: 'faculty', label: 'Faculty', icon: 'users', meta: 'active this term' },
  { key: 'subjects', label: 'Subjects', icon: 'book', meta: 'in the curriculum' },
  { key: 'attendance', label: 'Attendance', icon: 'trendUp', meta: 'across recorded sessions' },
];

const QUICK_ACTIONS = [
  {
    path: '/hod/faculty',
    title: 'Faculty accounts',
    detail: 'Profiles, workload, and access',
    icon: 'users',
  },
  {
    path: '/hod/assignments',
    title: 'Class assignments',
    detail: 'Balance subjects and sections',
    icon: 'layers',
  },
  {
    path: '/hod/timetable',
    title: 'Timetable',
    detail: 'Build and publish the week',
    icon: 'cal',
  },
  {
    path: '/hod/attendance',
    title: 'Attendance monitor',
    detail: 'Live sessions and defaulters',
    icon: 'checkCircle',
  },
];

function getGreeting(hour = new Date().getHours()) {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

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

function actionLabel(action = '') {
  return action
    .toLowerCase()
    .split('_')
    .map((word, index) =>
      index === 0 ? `${word.charAt(0).toUpperCase()}${word.slice(1)}` : word
    )
    .join(' ');
}

function activityIcon(action = '') {
  if (action.includes('ATTENDANCE')) return 'checkCircle';
  if (action.includes('TIMETABLE')) return 'cal';
  if (action.includes('FACULTY') || action.includes('USER')) return 'users';
  if (action.includes('MATERIAL')) return 'book';
  if (action.includes('ALLOCATION')) return 'layers';
  return 'shield';
}

function Skeleton() {
  return (
    <div className="erp-page" aria-busy="true" aria-label="Loading HOD dashboard">
      <div className="erp-page-header">
        <div className="erp-page-header__title-group">
          <div className="erp-skel h-[12px] w-40 rounded-[var(--radius-chip)]" />
          <div className="erp-skel h-[36px] w-64 rounded-[var(--radius-chip)]" />
          <div className="erp-skel h-[18px] w-80 rounded-[var(--radius-chip)]" />
        </div>
      </div>
      <div className="erp-skel h-[250px] w-full rounded-[var(--radius-card)]" />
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
  const { user } = useAuth();
  const navigate = useNavigate();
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

  const data = state.data || {};
  const department = data.department;
  const stats = data.stats || {};
  const attention = data.attention || [];

  const meaningfulActivity = useMemo(() => {
    const activityList = data.activity || [];
    return activityList
      .filter((item) => item.action !== 'AUTH_LOGIN' && item.action !== 'AUTH_LOGOUT')
      .slice(0, 5);
  }, [data.activity]);

  if (state.status === 'loading') return <Skeleton />;

  if (state.status === 'error') {
    return (
      <div className="erp-page">
        <div className="erp-card hod-state" role="alert">
          <span className="hod-state__icon is-bad" aria-hidden="true">
            <Icon name="warn" size={20} />
          </span>
          <div>
            <h1 className="erp-section-title">Dashboard unavailable</h1>
            <p className="hod-subtext">{state.error}</p>
          </div>
          <button type="button" onClick={fetchDashboard} className="hod-btn hod-btn--primary">
            Try again
          </button>
        </div>
      </div>
    );
  }

  const firstName = user?.name?.trim().split(/\s+/)[0] || 'there';
  const attendance = Number(stats.attendance) || 0;
  const attendanceTone = attention.length > 0 ? 'warn' : 'safe';
  const attentionCount = attention.length;

  const kpiMeta = {
    students: `${stats.students ?? 0} enrolled`,
    faculty: `${stats.faculty ?? 0} active`,
    subjects: `${stats.subjects ?? 0} subjects · ${stats.allocations ?? 0} allocations`,
    attendance: attendance >= 75 ? 'above the 75% threshold' : 'below the 75% threshold',
  };

  const summaryLine = attentionCount
    ? `${attentionCount} item${attentionCount === 1 ? '' : 's'} need${attentionCount === 1 ? 's' : ''} your attention right now.`
    : 'Every student is above the 75% attendance threshold.';

  return (
    <div className="erp-page hod-dashboard">
      <HodPageHeader
        eyebrow="Department workspace"
        title="Overview"
        titleId={headingId}
        description={
          department
            ? `${department.code} · ${department.name}`
            : 'No department assigned to this account'
        }
        actions={
          <span className="erp-chip">
            <span className="erp-dot erp-dot--safe" />
            Live department data
          </span>
        }
      />

      {!department ? (
        <div className="erp-card">
          <EmptyState
            title="No department is linked to this account"
            detail="Ask a Super Admin to assign this HOD account to a department before using the workspace."
            icon="building"
          />
        </div>
      ) : (
        <>
          <section className="hod-hero" aria-labelledby="hod-hero-title">
            <div className="hod-hero__content">
              <p className="hod-hero__eyebrow">
                <span className="erp-dot erp-dot--safe" />
                {getGreeting()}, {firstName}
              </p>
              <h2 id="hod-hero-title" className="hod-hero__title">
                Your department is running{' '}
                <span className="hod-hero__accent">
                  {attendance >= 75 ? 'steady' : 'below threshold'}
                </span>
                .
              </h2>
              <p className="hod-hero__copy">
                {summaryLine} {stats.faculty ?? 0} faculty, {stats.students ?? 0} students, and{' '}
                {stats.allocations ?? 0} active allocations across {stats.subjects ?? 0} subjects.
              </p>
              <div className="hod-hero__actions">
                <button
                  type="button"
                  className="hod-btn hod-btn--on-dark"
                  onClick={() => navigate('/hod/attendance')}
                >
                  Review attendance
                  <Icon name="arrowRight" size={15} />
                </button>
                <button
                  type="button"
                  className="hod-btn hod-btn--on-dark-ghost"
                  onClick={() => navigate('/hod/faculty')}
                >
                  Manage faculty
                </button>
              </div>
            </div>

            <div className="hod-hero__meter">
              <div
                className="hod-gauge"
                style={{ '--gauge': Math.max(0, Math.min(100, attendance)) }}
                role="img"
                aria-label={`Department attendance is ${attendance} percent`}
              >
                <div className="hod-gauge__inner">
                  <strong>{attendance}%</strong>
                  <span>attendance</span>
                </div>
              </div>
              <p className="hod-gauge__note">
                <span className={`erp-dot erp-dot--${attendanceTone}`} />
                {attendance >= 75 ? 'Above the 75% threshold' : 'Below the 75% threshold'}
              </p>
            </div>
          </section>

          <section className="hod-kpi-grid" aria-label="Department key metrics">
            {KPI_CARDS.map((card) => {
              const value = stats[card.key] ?? 0;
              return (
                <article
                  key={card.key}
                  className={`erp-card hod-stat ${card.key === 'attendance' ? 'is-accent' : ''}`}
                >
                  <div className="hod-stat__head">
                    <span className="hod-stat__icon" aria-hidden="true">
                      <Icon name={card.icon} size={16} />
                    </span>
                    <span className="hod-stat__label">{card.label}</span>
                  </div>
                  <div className="hod-stat__value tabular-nums">
                    {value}
                    {card.key === 'attendance' ? <span className="hod-stat__unit">%</span> : null}
                  </div>
                  <p className="hod-stat__meta">{kpiMeta[card.key] || card.meta}</p>
                  {card.key === 'attendance' ? (
                    <div className={`erp-progress ${attendance >= 75 ? '' : 'is-warn'}`}>
                      <span style={{ inlineSize: `${Math.min(100, attendance)}%` }} />
                    </div>
                  ) : null}
                </article>
              );
            })}
          </section>

          <div className="hod-dash-grid">
            <section className="erp-card hod-panel" aria-labelledby="hod-attention-title">
              <div className="erp-card__head">
                <div className="erp-card__title-group">
                  <h2 id="hod-attention-title" className="erp-card-title">
                    Needs attention
                  </h2>
                  <p className="erp-card-detail">
                    Items generated from current department data.
                  </p>
                </div>
                <span
                  className={`hod-count ${attentionCount ? 'is-warn' : 'is-safe'}`}
                  aria-label={`${attentionCount} attention items`}
                >
                  {attentionCount}
                </span>
              </div>

              {attention.length === 0 ? (
                <div className="hod-clear">
                  <span className="hod-clear__icon" aria-hidden="true">
                    <Icon name="checkCircle" size={20} />
                  </span>
                  <div>
                    <p className="hod-clear__title">All clear</p>
                    <p className="hod-clear__detail">
                      Attendance and workload are inside their configured thresholds.
                    </p>
                  </div>
                  <dl className="hod-health">
                    <div>
                      <dt>Attendance</dt>
                      <dd className="tabular-nums">{attendance}%</dd>
                      <dd className="hod-health__note">
                        {attendance >= 75 ? 'Above 75%' : 'Below 75%'}
                      </dd>
                    </div>
                    <div>
                      <dt>Allocations</dt>
                      <dd className="tabular-nums">{stats.allocations ?? 0}</dd>
                      <dd className="hod-health__note">Active classes</dd>
                    </div>
                    <div>
                      <dt>Defaulters</dt>
                      <dd className="tabular-nums">{stats.defaulters ?? 0}</dd>
                      <dd className="hod-health__note">Below 75%</dd>
                    </div>
                  </dl>
                </div>
              ) : (
                <div className="hod-list">
                  {attention.map((item) => {
                    const isStudent = String(item.id).startsWith('student-');
                    return (
                      <div key={item.id} className="hod-item">
                        <span
                          className={`hod-item__icon ${item.severity === 'warn' ? 'is-warn' : ''}`}
                          aria-hidden="true"
                        >
                          <Icon name={item.severity === 'warn' ? 'warn' : 'clock'} size={17} />
                        </span>
                        <div className="hod-item__body">
                          <p className="hod-item__title">{item.title}</p>
                          <p className="hod-item__detail">{item.detail}</p>
                        </div>
                        <button
                          type="button"
                          className="hod-text-action"
                          onClick={() => navigate(isStudent ? '/hod/attendance' : '/hod/faculty')}
                        >
                          Review
                          <Icon name="chevRight" size={13} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="erp-card hod-panel" aria-labelledby="hod-activity-title">
              <div className="erp-card__head">
                <div className="erp-card__title-group">
                  <h2 id="hod-activity-title" className="erp-card-title">
                    Recent activity
                  </h2>
                  <p className="erp-card-detail">Audited changes across this department.</p>
                </div>
                <span className="erp-chip">Last 8</span>
              </div>

              {meaningfulActivity.length === 0 ? (
                <EmptyState
                  title="No activity recorded yet"
                  detail="HOD actions and department changes will appear here as modules are used."
                  icon="clock"
                />
              ) : (
                <div className="hod-activity">
                  {meaningfulActivity.map((item) => (
                    <div key={item.id} className="hod-activity__row">
                      <span className="hod-activity__icon" aria-hidden="true">
                        <Icon name={activityIcon(item.action)} size={16} />
                      </span>
                      <div className="hod-activity__body">
                        <p className="hod-activity__title">{actionLabel(item.action)}</p>
                        <p className="hod-activity__meta">
                          {item.entityType}
                          {item.entityId ? ` #${item.entityId}` : ''} · {item.actor}
                        </p>
                      </div>
                      <time className="hod-activity__time" dateTime={item.createdAt}>
                        {formatDate(item.createdAt)}
                      </time>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className="hod-quick" aria-labelledby="hod-quick-title">
            <div className="hod-quick__head">
              <div>
                <h2 id="hod-quick-title" className="erp-section-title">
                  Jump back in
                </h2>
                <p className="erp-card-detail">The four places HODs use most often.</p>
              </div>
            </div>
            <div className="hod-quick__grid">
              {QUICK_ACTIONS.map((action) => (
                <button
                  key={action.path}
                  type="button"
                  className="hod-quick__card"
                  onClick={() => navigate(action.path)}
                >
                  <span className="hod-quick__icon" aria-hidden="true">
                    <Icon name={action.icon} size={18} />
                  </span>
                  <span className="hod-quick__copy">
                    <strong>{action.title}</strong>
                    <span>{action.detail}</span>
                  </span>
                  <span className="hod-quick__arrow" aria-hidden="true">
                    <Icon name="arrowRight" size={15} />
                  </span>
                </button>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
