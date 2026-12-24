import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/authUtils';
import { loadHodDashboard } from '../../lib/hodApi';
import Icon from '../../shared/icons';
import HodPageHeader from './HodPageHeader';
import './hod.css';

const KPI_CARDS = [
  { key: 'students', label: 'Students', icon: 'users', meta: 'enrolled in the department', path: '/hod/attendance' },
  { key: 'faculty', label: 'Faculty', icon: 'users', meta: 'active this term', path: '/hod/faculty' },
  { key: 'subjects', label: 'Subjects', icon: 'book', meta: 'in the curriculum', path: '/hod/subjects' },
  { key: 'attendance', label: 'Attendance', icon: 'trendUp', meta: 'across recorded sessions', path: '/hod/attendance' },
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

function entityLabel(entityType = '') {
  const normalized = String(entityType || '').trim();
  if (!normalized) return 'Department record';
  const map = {
    faculty_score_sheet: 'Score sheet',
    class_allocation: 'Class allocation',
    timetable_slot: 'Timetable slot',
    attendance_session: 'Attendance session',
    attendance_record: 'Attendance record',
    material_item: 'Study material',
    faculty_profile: 'Faculty profile',
    student_profile: 'Student profile',
  };
  if (map[normalized]) return map[normalized];
  return normalized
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

function activityTone(action = '') {
  if (action.includes('ATTENDANCE') || action.includes('PUBLISH')) return 'is-safe';
  if (action.includes('OVERRIDE') || action.includes('REOPEN') || action.includes('ALERT')) {
    return 'is-warn';
  }
  return 'is-accent';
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
  const [activeIndex, setActiveIndex] = useState(0);
  const carouselRef = useRef(null);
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
  const attention = useMemo(() => data.attention || [], [data.attention]);

  const carouselCards = useMemo(
    () =>
      attention.map((item, idx) => {
        const id = String(item.id || '');
        const isStudent = id.startsWith('student-');
        const isFaculty = id.startsWith('faculty-');
        const cleanTitle = isFaculty
          ? item.title.replace(/\s+has no class allocation$/i, '').trim()
          : isStudent
            ? item.title.replace(/\s+is below the attendance threshold$/i, '').trim()
            : item.title;
        const initialsText = cleanTitle
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((w) => w[0]?.toUpperCase() || '')
          .join('');
        return {
          ...item,
          index: idx + 1,
          isStudent,
          isFaculty,
          displayTitle: cleanTitle || item.title,
          initials: initialsText || 'ER',
          badgeLabel: isStudent ? 'Below 75%' : isFaculty ? 'Unallocated' : 'Notice',
          actionLabel: isStudent ? 'Review attendance' : isFaculty ? 'Assign subject' : 'Review',
          targetPath: isStudent ? '/hod/attendance' : isFaculty ? '/hod/assignments' : '/hod/faculty',
        };
      }),
    [attention]
  );

  const stepCarousel = (dir) => {
    const track = carouselRef.current;
    if (!track) return;
    const firstCard = track.firstElementChild;
    const cardWidth = firstCard ? firstCard.getBoundingClientRect().width + 12 : 240;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    track.scrollBy({ left: dir * cardWidth, behavior: reduced ? 'auto' : 'smooth' });
  };

  const handleCarouselScroll = () => {
    const track = carouselRef.current;
    if (!track || !track.firstElementChild) return;
    const cardWidth = track.firstElementChild.getBoundingClientRect().width + 12;
    if (cardWidth <= 0) return;
    const idx = Math.min(
      Math.max(0, Math.round(track.scrollLeft / cardWidth)),
      Math.max(0, carouselCards.length - 1)
    );
    setActiveIndex(idx);
  };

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
          <button type="button" onClick={fetchDashboard} className="erp-btn erp-btn--primary">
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
          <span className="erp-chip erp-chip--safe">
            <span className="erp-dot erp-dot--safe" />
            Live department data
          </span>
        }
      />

      {!department ? (
        <div className="erp-card">
          <EmptyState
            title="No department is linked to this account"
            detail="Ask an Admin to assign this HOD account to a department before using the workspace."
            icon="building"
          />
        </div>
      ) : (
        <>
          <section className="hod-hero" aria-labelledby="hod-hero-title">
            <div className="hod-hero__content">
              <p className="hod-hero__eyebrow">
                <span className={`erp-dot ${attendance >= 75 ? 'erp-dot--info' : 'erp-dot--bad'}`} />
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
                  className="erp-btn erp-btn--primary"
                  onClick={() => navigate('/hod/attendance')}
                >
                  Review attendance
                  <Icon name="arrowRight" size={15} />
                </button>
                <button
                  type="button"
                  className="erp-btn erp-btn--secondary"
                  onClick={() => navigate('/hod/faculty')}
                >
                  Manage faculty
                </button>
              </div>
            </div>

            <div className="hod-hero__meter">
              <div
                className={`hod-gauge ${attendance < 75 ? 'is-bad' : ''}`}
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
                <span className={`erp-dot erp-dot--${attendance < 75 ? 'bad' : attendanceTone}`} />
                {attendance >= 75 ? 'Above the 75% threshold' : 'Below the 75% threshold'}
              </p>
            </div>
          </section>

          <section className="hod-kpi-grid" aria-label="Department key metrics">
            {KPI_CARDS.map((card) => {
              const value = stats[card.key] ?? 0;
              return (
                <button
                  key={card.key}
                  type="button"
                  onClick={() => navigate(card.path)}
                  className={`erp-card hod-stat hod-stat--btn ${
                    card.key === 'attendance' ? (attendance < 75 ? 'is-bad' : 'is-accent') : ''
                  }`}
                >
                  <div className="hod-stat__head">
                    <span className="hod-stat__icon" aria-hidden="true">
                      <Icon name={card.icon} size={16} />
                    </span>
                    <span className="hod-stat__label">{card.label}</span>
                    <Icon name="arrowRight" size={14} className="hod-stat__go" />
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
                </button>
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
                <div className="hod-carousel-head-controls">
                  {attentionCount > 1 && (
                    <div className="hod-carousel-nav" aria-label="Carousel navigation">
                      <button
                        type="button"
                        className="erp-icon-btn"
                        onClick={() => stepCarousel(-1)}
                        disabled={activeIndex <= 0}
                        aria-label="Previous attention card"
                      >
                        <Icon name="chevLeft" size={15} />
                      </button>
                      <button
                        type="button"
                        className="erp-icon-btn"
                        onClick={() => stepCarousel(1)}
                        disabled={activeIndex >= carouselCards.length - 1}
                        aria-label="Next attention card"
                      >
                        <Icon name="chevRight" size={15} />
                      </button>
                    </div>
                  )}
                  <span
                    className={`hod-count ${attentionCount ? 'is-warn' : 'is-safe'}`}
                    aria-label={`${attentionCount} attention items`}
                  >
                    {attentionCount}
                  </span>
                </div>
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
                <div className="hod-carousel-wrap">
                  <div
                    ref={carouselRef}
                    className="hod-carousel"
                    role="region"
                    aria-label="Department attention cards"
                    onScroll={handleCarouselScroll}
                  >
                    {carouselCards.map((card) => {
                      const cardTone = card.isStudent
                        ? 'is-bad'
                        : card.isFaculty || card.severity === 'warn'
                          ? 'is-warn'
                          : '';
                      return (
                        <article
                          key={card.id}
                          className={`hod-carousel-card ${cardTone}`}
                        >
                          <div className="hod-carousel-card__top">
                            <span
                              className={`hod-carousel-avatar ${cardTone}`}
                              aria-hidden="true"
                            >
                              {card.isStudent ? <Icon name="warn" size={15} /> : card.initials}
                            </span>
                            <span className={`hod-status ${cardTone}`}>
                              {card.badgeLabel}
                            </span>
                            <span className="hod-carousel-index tabular-nums">
                              {card.index}/{carouselCards.length}
                            </span>
                          </div>

                          <div className="hod-carousel-card__body">
                            <h3 className="hod-carousel-card__title">{card.displayTitle}</h3>
                            <p className="hod-carousel-card__detail">{card.detail}</p>
                          </div>

                          <div className="hod-carousel-card__foot">
                            <button
                              type="button"
                              className="erp-btn erp-btn--secondary"
                              onClick={() => navigate(card.targetPath)}
                            >
                              <span>{card.actionLabel}</span>
                              <Icon name="chevRight" size={14} />
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>

                  {carouselCards.length > 1 && (
                    <div className="hod-carousel-foot">
                      <span className="hod-carousel-hint">
                        Swipe or use arrows · Showing {Math.min(activeIndex + 1, carouselCards.length)} of{' '}
                        {carouselCards.length}
                      </span>
                    </div>
                  )}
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
                <div className="hod-activity" role="list">
                  {meaningfulActivity.map((item) => (
                    <div key={item.id} className="hod-activity__row" role="listitem">
                      <span
                        className={`hod-activity__icon ${activityTone(item.action)}`}
                        aria-hidden="true"
                      >
                        <Icon name={activityIcon(item.action)} size={16} />
                      </span>
                      <div className="hod-activity__body">
                        <p className="hod-activity__title">{actionLabel(item.action)}</p>
                        <p className="hod-activity__meta">
                          {entityLabel(item.entityType)}
                          {item.entityId ? ` #${item.entityId}` : ''}
                        </p>
                      </div>
                      <span className="hod-activity__actor">{item.actor || 'System'}</span>
                      <time className="hod-activity__time tabular-nums" dateTime={item.createdAt}>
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
