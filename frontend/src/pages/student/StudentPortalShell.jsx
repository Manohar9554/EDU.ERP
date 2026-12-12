import { Suspense, useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/authUtils';
import { STUDENT_PROFILE } from '../../data/studentProfile';
import { MODELS, getModelById } from '../../modules/registry';
import { loadStudentProfile } from '../../lib/studentApi';
import HomeHub from '../HomeHub';
import BrandLogo from '../../shared/BrandLogo';
import ErrorBoundary from '../../shared/ErrorBoundary';
import Icon from '../../shared/icons';
import ModulePlaceholder from '../../shared/ModulePlaceholder';
import { useColorScheme } from '../../shared/theme';
import NotificationCenter from '../../models/Notifications/NotificationCenter';
import '../../App.css';

function readActiveModelId(pathname = '') {
  if (typeof window !== 'undefined') {
    const match = window.location.hash.match(/^#model=([a-z0-9-]+)$/i);
    if (match) return match[1];
  }
  const pathMatch = String(pathname || '').match(/^\/student\/([a-z0-9-]+)$/i);
  if (pathMatch && getModelById(pathMatch[1])) return pathMatch[1];
  return null;
}

function ModelFallback() {
  return (
    <div className="erp-page" aria-busy="true" aria-label="Loading module">
      <div className="erp-skel h-10 max-w-xs" />
      <div className="erp-skel h-24" />
      <div className="erp-skel h-72" />
    </div>
  );
}

export default function StudentPortalShell() {
  const location = useLocation();
  const [activeId, setActiveId] = useState(() => readActiveModelId(location.pathname));
  const [profile, setProfile] = useState(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const { user, logout } = useAuth();
  const { resolved: theme, toggle: toggleTheme } = useColorScheme();
  const navigate = useNavigate();

  const handleLogout = useCallback(async () => {
    await logout();
    navigate('/login', { replace: true, state: null });
  }, [logout, navigate]);

  const activeModel = activeId ? getModelById(activeId) : null;
  const displayName = user?.name || profile?.name || STUDENT_PROFILE.name;
  const programLabel = profile?.programName || STUDENT_PROFILE.program;
  const academicYearLabel = profile?.academicYear
    ? `Academic Year ${profile.academicYear}`
    : STUDENT_PROFILE.academicYear;
  const initials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  useEffect(() => {
    let cancelled = false;
    loadStudentProfile()
      .then((student) => {
        if (!cancelled) setProfile(student);
      })
      .catch(() => {
        // The mock chrome profile remains as a fallback; module data still
        // surfaces its own API errors with a retry action.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const syncFromLocation = () => setActiveId(readActiveModelId(window.location.pathname));
    Promise.resolve().then(() => {
      syncFromLocation();
    });
    window.addEventListener('hashchange', syncFromLocation);
    window.addEventListener('popstate', syncFromLocation);
    return () => {
      window.removeEventListener('hashchange', syncFromLocation);
      window.removeEventListener('popstate', syncFromLocation);
    };
  }, [location.pathname]);

  useEffect(() => {
    document.title = activeModel ? `${activeModel.title} · EDU.ERP` : 'EDU.ERP — Student Portal';
  }, [activeModel]);

  const openModel = useCallback((id) => {
    setActiveId(id);
    if (window.location.pathname !== '/student') {
      navigate(`/student#model=${id}`);
      return;
    }
    if (window.location.hash !== `#model=${id}`) {
      window.location.hash = `model=${id}`;
    }
  }, [navigate]);

  const goHome = useCallback(() => {
    setActiveId(null);
    if (window.location.pathname !== '/student' || window.location.hash) {
      navigate('/student');
    }
  }, [navigate]);

  const ActiveComponent = activeModel?.component || null;
  const nextThemeLabel = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

  return (
    <div className="erp-shell" data-theme={theme}>
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>

      {/* Mobile Top Bar (< 960px, 56px) */}
      <header className="erp-mobile-bar">
        <button
          type="button"
          onClick={goHome}
          className="erp-mobile-brand"
          aria-label="Go to Student Workspace Hub"
        >
          <BrandLogo />
          <span className="flex items-baseline gap-2 min-w-0">
            <span className="text-[15px] font-semibold tracking-tight text-[var(--ink-primary)] leading-[20px]">
              EDU.ERP
            </span>
            <span className="text-[12px] leading-[16px] text-[var(--ink-muted)] truncate">
              {programLabel}
            </span>
          </span>
        </button>

        <div className="flex items-center gap-2">
          <div className="ntf-mobile-wrap">
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label={`Notifications (${unreadCount} unread)`}
              className="erp-mobile-theme"
            >
              <Icon name="bell" size={16} />
            </button>
            {unreadCount > 0 && <span className="ntf-mobile-dot" aria-hidden="true" />}
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-pressed={theme === 'dark'}
            aria-label={nextThemeLabel}
            className="erp-mobile-theme"
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
          </button>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Sign out"
            className="erp-mobile-theme"
          >
            <Icon name="logOut" size={16} />
          </button>
        </div>
      </header>

      <div className="erp-layout">
        {/* Desktop Persistent Sidebar (248px at >= 960px) */}
        <aside className="erp-sidebar-desktop" aria-label="Sidebar">
          <div className="erp-sidebar__inner">
            <div className="erp-sidebar__brand">
              <button
                type="button"
                onClick={goHome}
                className="flex items-center gap-3 border-0 bg-transparent p-0 text-left cursor-pointer min-h-[40px]"
              >
                <BrandLogo />
                <span className="grid">
                  <span className="text-[15px] font-semibold tracking-tight text-[var(--ink-primary)] leading-[20px]">
                    EDU.ERP
                  </span>
                  <span className="text-[12px] leading-[16px] text-[var(--ink-muted)]">
                    {programLabel}
                  </span>
                </span>
              </button>
            </div>

            <nav className="erp-sidebar__nav" aria-label="Portal modules">
              <div className="erp-sidebar__group">
                <p className="erp-sidebar__label">Workspace</p>
                <button
                  type="button"
                  onClick={goHome}
                  aria-current={!activeModel ? 'page' : undefined}
                  className={`erp-side-item ${!activeModel ? 'is-active' : ''}`}
                >
                  <span className="erp-side-item__icon">
                    <Icon name="grid" size={18} />
                  </span>
                  <span>Hub</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNotifOpen(true)}
                  className="erp-side-item"
                >
                  <span className="erp-side-item__icon">
                    <Icon name="bell" size={18} />
                  </span>
                  <span>Notifications</span>
                  {unreadCount > 0 && <span className="ntf-nav-badge">{unreadCount}</span>}
                </button>
              </div>

              <div className="erp-sidebar__group">
                <p className="erp-sidebar__label">Modules</p>
                <ul className="erp-sidebar__list">
                  {MODELS.map((mod) => {
                    const isCurrent = activeModel?.id === mod.id;
                    return (
                      <li key={mod.id}>
                        <button
                          type="button"
                          onClick={() => openModel(mod.id)}
                          aria-current={isCurrent ? 'page' : undefined}
                          className={`erp-side-item ${isCurrent ? 'is-active' : ''}`}
                        >
                          <span className="erp-side-item__icon">
                            <Icon name={mod.icon} size={18} />
                          </span>
                          <span className="truncate">{mod.title}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </nav>

            <div className="erp-sidebar__footer">
              <div className="erp-side-profile">
                <span className="erp-side-avatar" aria-hidden="true">
                  {initials || STUDENT_PROFILE.initials}
                </span>
                <div className="grid min-w-0">
                  <span className="text-[13px] font-medium leading-[18px] text-[var(--ink-primary)] truncate">
                    {displayName}
                  </span>
                  <span className="text-[12px] leading-[16px] text-[var(--ink-muted)] truncate">
                    {academicYearLabel}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={toggleTheme}
                aria-pressed={theme === 'dark'}
                aria-label={nextThemeLabel}
                className="erp-side-theme"
              >
                <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
                <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
              </button>

              <button
                type="button"
                onClick={handleLogout}
                className="erp-side-theme"
              >
                <Icon name="logOut" size={16} />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        </aside>

        <main id="main-content" className="erp-workspace" tabIndex={-1}>
          {!activeModel ? (
            <HomeHub onOpenModel={openModel} />
          ) : (
            <ErrorBoundary key={activeModel.id} onBack={goHome}>
              <Suspense fallback={<ModelFallback />}>
                {ActiveComponent ? (
                  <ActiveComponent theme={theme} />
                ) : (
                  <ModulePlaceholder module={activeModel} onBack={goHome} />
                )}
              </Suspense>
            </ErrorBoundary>
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (< 960px, 64px + safe-area) */}
      <nav className="erp-bottom-nav" aria-label="Portal navigation">
        <ul className="erp-bottom-nav__list">
          <li>
            <button
              type="button"
              onClick={goHome}
              aria-current={!activeModel ? 'page' : undefined}
              className={`erp-bottom-tab ${!activeModel ? 'is-active' : ''}`}
            >
              <span className="erp-bottom-tab__icon">
                <Icon name="grid" size={18} />
              </span>
              <span className="erp-bottom-tab__label">Hub</span>
            </button>
          </li>

          {MODELS.map((mod) => {
            const isCurrent = activeModel?.id === mod.id;
            return (
              <li key={mod.id}>
                <button
                  type="button"
                  onClick={() => openModel(mod.id)}
                  aria-current={isCurrent ? 'page' : undefined}
                  className={`erp-bottom-tab ${isCurrent ? 'is-active' : ''}`}
                >
                  <span className="erp-bottom-tab__icon">
                    <Icon name={mod.icon} size={18} />
                  </span>
                  <span className="erp-bottom-tab__label">{mod.title}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <NotificationCenter
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        onOpenModel={openModel}
        onUnreadChange={setUnreadCount}
      />
    </div>
  );
}
