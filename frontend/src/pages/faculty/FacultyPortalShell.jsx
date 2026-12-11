import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/authUtils';
import ErrorBoundary from '../../shared/ErrorBoundary';
import Icon from '../../shared/icons';
import { useColorScheme } from '../../shared/theme';

export default function FacultyPortalShell() {
  const { user, logout, hasPermission } = useAuth();
  const { resolved: theme, toggle: toggleTheme } = useColorScheme();
  const navigate = useNavigate();
  const location = useLocation();

  const navItems = [
    {
      path: '/faculty/attendance',
      label: 'Attendance & QR',
      icon: 'qr',
      visible: hasPermission('attendance:mark'),
    },
    {
      path: '/faculty/scores',
      label: 'Internal Scores',
      icon: 'trophy',
      visible: hasPermission('scores:manage'),
    },
    {
      path: '/faculty/materials',
      label: 'Materials',
      icon: 'book',
      visible: hasPermission('drive:manage'),
    },
  ].filter((item) => item.visible);

  const isRouteActive = (path) => location.pathname.startsWith(path);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true, state: null });
  };

  const nextThemeLabel = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
  const initials = (user?.name || 'FAC')
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="erp-shell" data-theme={theme}>
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>

      <header className="erp-mobile-bar">
        <button
          type="button"
          onClick={() => navigate('/faculty/attendance')}
          className="erp-mobile-brand"
          aria-label="Go to Faculty Portal"
        >
          <span className="erp-brand-mark" aria-hidden="true">
            E
          </span>
          <span className="flex items-baseline gap-2 min-w-0">
            <span className="text-[15px] font-semibold tracking-tight text-[var(--ink-primary)] leading-[20px]">
              EDU.ERP
            </span>
            <span className="text-[12px] leading-[16px] text-[var(--ink-muted)] truncate">
              Faculty Portal
            </span>
          </span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            aria-pressed={theme === 'dark'}
            aria-label={nextThemeLabel}
            className="erp-mobile-theme"
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
          </button>
          <button type="button" onClick={handleLogout} aria-label="Sign out" className="erp-mobile-theme">
            <Icon name="logOut" size={16} />
          </button>
        </div>
      </header>

      <div className="erp-layout">
        <aside className="erp-sidebar-desktop" aria-label="Faculty sidebar">
          <div className="erp-sidebar__inner">
            <div className="erp-sidebar__brand">
              <button
                type="button"
                onClick={() => navigate('/faculty/attendance')}
                className="flex items-center gap-3 border-0 bg-transparent p-0 text-left cursor-pointer min-h-[40px]"
              >
                <span className="erp-brand-mark" aria-hidden="true">
                  E
                </span>
                <span className="grid">
                  <span className="text-[15px] font-semibold tracking-tight text-[var(--ink-primary)] leading-[20px]">
                    EDU.ERP
                  </span>
                  <span className="text-[12px] leading-[16px] text-[var(--ink-muted)]">
                    Faculty Portal
                  </span>
                </span>
              </button>
            </div>

            <nav className="erp-sidebar__nav" aria-label="Faculty modules">
              <div className="erp-sidebar__group">
                <p className="erp-sidebar__label">Teaching</p>
                <ul className="erp-sidebar__list">
                  {navItems.map((item) => {
                    const active = isRouteActive(item.path);
                    return (
                      <li key={item.path}>
                        <button
                          type="button"
                          onClick={() => navigate(item.path)}
                          aria-current={active ? 'page' : undefined}
                          className={`erp-side-item ${active ? 'is-active' : ''}`}
                        >
                          <span className="erp-side-item__icon">
                            <Icon name={item.icon} size={18} />
                          </span>
                          <span className="truncate">{item.label}</span>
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
                  {initials || 'FA'}
                </span>
                <div className="grid min-w-0">
                  <span className="text-[13px] font-medium leading-[18px] text-[var(--ink-primary)] truncate">
                    {user?.name || 'Faculty'}
                  </span>
                  <span className="text-[12px] leading-[16px] text-[var(--ink-muted)] truncate">
                    Academic Year 2026–27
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

              <button type="button" onClick={handleLogout} className="erp-side-theme">
                <Icon name="logOut" size={16} />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        </aside>

        <main id="main-content" className="erp-workspace" tabIndex={-1}>
          <ErrorBoundary key={location.pathname} onBack={() => navigate('/faculty/attendance')}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>

      <nav className="erp-bottom-nav" aria-label="Faculty mobile navigation">
        <ul className="erp-bottom-nav__list">
          {navItems.map((item) => {
            const active = isRouteActive(item.path);
            return (
              <li key={item.path}>
                <button
                  type="button"
                  onClick={() => navigate(item.path)}
                  aria-current={active ? 'page' : undefined}
                  className={`erp-bottom-tab ${active ? 'is-active' : ''}`}
                >
                  <span className="erp-bottom-tab__icon">
                    <Icon name={item.icon} size={18} />
                  </span>
                  <span className="erp-bottom-tab__label">{item.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
