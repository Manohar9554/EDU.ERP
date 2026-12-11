import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/authUtils';
import ErrorBoundary from '../../shared/ErrorBoundary';
import Icon from '../../shared/icons';
import { useColorScheme } from '../../shared/theme';
import './admin.css';

export default function AdminLayout() {
  const { user, logout, hasPermission, hasAnyPermission } = useAuth();
  const { resolved: theme, toggle: toggleTheme } = useColorScheme();
  const navigate = useNavigate();
  const location = useLocation();

  const navItems = [
    {
      path: '/admin',
      label: 'Overview',
      icon: 'grid',
      visible: hasPermission('admin:overview:read'),
    },
    {
      path: '/admin/academics',
      label: 'Academics',
      icon: 'building',
      visible: hasAnyPermission([
        'department:read',
        'academic_year:read',
        'program:read',
        'division:read',
        'subject:read',
      ]),
    },
    {
      path: '/admin/users',
      label: 'Users & RBAC',
      icon: 'users',
      visible: hasAnyPermission(['user:read', 'rbac:read']),
    },
    {
      path: '/admin/allocations',
      label: 'Allocations',
      icon: 'layers',
      visible: hasPermission('allocation:read'),
    },
  ].filter((item) => item.visible);

  const isRouteActive = (path) =>
    path === '/admin' ? location.pathname === '/admin' : location.pathname.startsWith(path);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true, state: null });
  };

  const nextThemeLabel = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
  const initials = (user?.name || 'SA')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="erp-shell" data-theme={theme}>
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>

      {/* Mobile Top Bar (< 960px, 56px) */}
      <header className="erp-mobile-bar">
        <button
          type="button"
          onClick={() => navigate('/admin')}
          className="erp-mobile-brand"
          aria-label="Go to Admin Overview"
        >
          <span className="erp-brand-mark" aria-hidden="true">
            E
          </span>
          <span className="flex items-baseline gap-2 min-w-0">
            <span className="text-[15px] font-semibold tracking-tight text-[var(--ink-primary)] leading-[20px]">
              EDU.ERP
            </span>
            <span className="text-[12px] leading-[16px] text-[var(--ink-muted)] truncate">
              Admin Console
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
        <aside className="erp-sidebar-desktop" aria-label="Admin sidebar">
          <div className="erp-sidebar__inner">
            <div className="erp-sidebar__brand">
              <button
                type="button"
                onClick={() => navigate('/admin')}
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
                    Admin Console
                  </span>
                </span>
              </button>
            </div>

            <nav className="erp-sidebar__nav" aria-label="Admin modules">
              <div className="erp-sidebar__group">
                <p className="erp-sidebar__label">Administration</p>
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
                  {initials || 'SA'}
                </span>
                <div className="grid min-w-0">
                  <span className="text-[13px] font-medium leading-[18px] text-[var(--ink-primary)] truncate">
                    {user?.name || 'Super Admin'}
                  </span>
                  <span className="text-[12px] leading-[16px] text-[var(--ink-muted)] truncate">
                    {user?.roleName || user?.role}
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
          <ErrorBoundary key={location.pathname} onBack={() => navigate('/admin')}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (< 960px, 64px + safe-area) */}
      <nav className="erp-bottom-nav" aria-label="Admin mobile navigation">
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
