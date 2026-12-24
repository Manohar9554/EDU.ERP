import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/authUtils';
import BrandLogo, { BrandWordmark } from './BrandLogo';
import Icon from './icons';
import { useColorScheme } from './theme';

const SIDEBAR_STORAGE_KEY = 'edu_erp_sidebar_collapsed';

function readInitialCollapsed() {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Shared chrome for every authenticated portal. Role shells provide their
 * navigation model; the top bar, sidebar, mobile tabs, theme toggle and
 * sign-out all stay in one place.
 */
export default function PortalShell({
  brandSub,
  homePath,
  mobileHomeLabel,
  sidebarAriaLabel,
  sidebarGroups = [],
  mobileActions = null,
  footerName,
  footerMeta,
  initials,
  children,
}) {
  const { user, logout } = useAuth();
  const { resolved: theme, toggle: toggleTheme } = useColorScheme();
  const [collapsed, setCollapsed] = useState(readInitialCollapsed);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  // Close mobile drawer when route changes or Escape is pressed
  useEffect(() => {
    Promise.resolve().then(() => setMobileMenuOpen(false));
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const totalSidebarBadges = sidebarGroups.reduce(
    (acc, group) =>
      acc + (group.items || []).reduce((sum, item) => sum + (Number(item.badge) || 0), 0),
    0
  );

  const runNavClick = (fn) => {
    setMobileMenuOpen(false);
    if (typeof fn === 'function') fn();
  };

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleLogout = async () => {
    await logout();
    navigate('/', { replace: true, state: null });
  };

  const goHome = () => {
    if (location.pathname !== homePath || location.search) {
      navigate(homePath);
    }
  };
  const nextThemeLabel = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

  return (
    <div className="erp-shell" data-theme={theme} data-role={user?.role || undefined}>
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>

      <header className="erp-mobile-bar">
        <div className="erp-mobile-left">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={mobileMenuOpen}
            className="erp-icon-btn erp-mobile-menu-btn"
          >
            <Icon name="menu" size={18} />
            {totalSidebarBadges > 0 ? (
              <span className="erp-mobile-menu-dot" aria-hidden="true" />
            ) : null}
          </button>
          <button
            type="button"
            onClick={goHome}
            className="erp-mobile-brand"
            aria-label={mobileHomeLabel}
          >
            <BrandLogo />
            <span className="erp-brand-copy">
              <BrandWordmark className="erp-brand-name" />
              <span className="erp-brand-sub">{brandSub}</span>
            </span>
          </button>
        </div>

        <div className="erp-mobile-actions">
          {mobileActions}
          <span className="erp-mobile-avatar" aria-hidden="true">
            {initials}
          </span>
        </div>
      </header>

      <div className="erp-layout">
        <aside
          className={`erp-sidebar-desktop ${collapsed ? 'is-collapsed' : ''}`}
          aria-label={sidebarAriaLabel}
        >
          <div className="erp-sidebar__inner">
            <div className="erp-sidebar__brand">
              <button
                type="button"
                onClick={collapsed ? toggleCollapsed : goHome}
                className="erp-sidebar__brand-btn"
                aria-label={collapsed ? 'Expand sidebar' : mobileHomeLabel}
                aria-expanded={collapsed ? false : undefined}
                title={collapsed ? 'Expand sidebar' : undefined}
              >
                <BrandLogo />
                {!collapsed && (
                  <span className="erp-brand-copy">
                    <BrandWordmark className="erp-brand-name" />
                    <span className="erp-brand-sub">{brandSub}</span>
                  </span>
                )}
              </button>
              {!collapsed && (
                <button
                  type="button"
                  onClick={toggleCollapsed}
                  className="erp-sidebar__collapse"
                  aria-label="Collapse sidebar"
                  aria-expanded={true}
                  title="Collapse sidebar"
                >
                  <Icon name="chevLeft" size={15} />
                </button>
              )}
            </div>

            <nav className="erp-sidebar__nav" aria-label={sidebarAriaLabel}>
              {sidebarGroups.map((group) => (
                <div className="erp-sidebar__group" key={group.label}>
                  {!collapsed && <p className="erp-sidebar__label">{group.label}</p>}
                  <ul className="erp-sidebar__list">
                    {group.items.map((item) => (
                      <li key={item.key}>
                        <button
                          type="button"
                          onClick={item.onClick}
                          aria-current={item.active ? 'page' : undefined}
                          title={collapsed ? item.label : undefined}
                          className={`erp-side-item ${item.active ? 'is-active' : ''}`}
                        >
                          <span className="erp-side-item__icon">
                            <Icon name={item.icon} size={18} />
                          </span>
                          {!collapsed && <span className="truncate">{item.label}</span>}
                          {item.badge ? (
                            <span
                              className={`ntf-nav-badge ${
                                item.badgeTone === 'warn' ? 'is-warn' : ''
                              } ${collapsed ? 'is-compact' : ''}`.trim()}
                            >
                              {item.badge}
                            </span>
                          ) : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>

            <div className="erp-sidebar__footer">
              <div className="erp-side-profile" title={collapsed ? `${footerName} · ${footerMeta}` : undefined}>
                <span className="erp-side-avatar" aria-hidden="true">
                  {initials}
                </span>
                {!collapsed && (
                  <div className="erp-side-profile__copy">
                    <span className="erp-side-profile__name">{footerName}</span>
                    <span className="erp-side-profile__meta">{footerMeta}</span>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={toggleTheme}
                aria-pressed={theme === 'dark'}
                aria-label={nextThemeLabel}
                title={collapsed ? (theme === 'dark' ? 'Light mode' : 'Dark mode') : undefined}
                className="erp-side-theme"
              >
                <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
                {!collapsed && <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>}
              </button>

              <button
                type="button"
                onClick={handleLogout}
                title={collapsed ? 'Sign out' : undefined}
                aria-label="Sign out"
                className="erp-side-theme"
              >
                <Icon name="logOut" size={16} />
                {!collapsed && <span>Sign out</span>}
              </button>
            </div>
          </div>
        </aside>

        <main id="main-content" className="erp-workspace" tabIndex={-1}>
          {children}
        </main>
      </div>

      {/* Mobile slide-over navigation drawer */}
      <div
        className={`erp-mobile-drawer-backdrop ${mobileMenuOpen ? 'is-open' : ''}`}
        aria-hidden={!mobileMenuOpen}
        onClick={() => setMobileMenuOpen(false)}
      />
      <aside
        className={`erp-mobile-drawer ${mobileMenuOpen ? 'is-open' : ''}`}
        aria-label={sidebarAriaLabel}
        aria-hidden={!mobileMenuOpen}
      >
        <div className="erp-mobile-drawer__head">
          <button
            type="button"
            onClick={() => runNavClick(goHome)}
            className="erp-mobile-brand"
            aria-label={mobileHomeLabel}
          >
            <BrandLogo />
            <span className="erp-brand-copy">
              <BrandWordmark className="erp-brand-name" />
              <span className="erp-brand-sub">{brandSub}</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="erp-icon-btn"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <nav className="erp-sidebar__nav" aria-label={sidebarAriaLabel}>
          {sidebarGroups.map((group) => (
            <div className="erp-sidebar__group" key={group.label}>
              <p className="erp-sidebar__label">{group.label}</p>
              <ul className="erp-sidebar__list">
                {group.items.map((item) => (
                  <li key={item.key}>
                    <button
                      type="button"
                      tabIndex={mobileMenuOpen ? 0 : -1}
                      onClick={() => runNavClick(item.onClick)}
                      aria-current={item.active ? 'page' : undefined}
                      className={`erp-side-item ${item.active ? 'is-active' : ''}`}
                    >
                      <span className="erp-side-item__icon">
                        <Icon name={item.icon} size={18} />
                      </span>
                      <span className="truncate">{item.label}</span>
                      {item.badge ? (
                        <span
                          className={`ntf-nav-badge ${
                            item.badgeTone === 'warn' ? 'is-warn' : ''
                          }`.trim()}
                        >
                          {item.badge}
                        </span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="erp-sidebar__footer">
          <div className="erp-side-profile">
            <span className="erp-side-avatar" aria-hidden="true">
              {initials}
            </span>
            <div className="erp-side-profile__copy">
              <span className="erp-side-profile__name">{footerName}</span>
              <span className="erp-side-profile__meta">{footerMeta}</span>
            </div>
          </div>

          <button
            type="button"
            tabIndex={mobileMenuOpen ? 0 : -1}
            onClick={toggleTheme}
            aria-pressed={theme === 'dark'}
            className="erp-side-theme"
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
            <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
          </button>

          <button
            type="button"
            tabIndex={mobileMenuOpen ? 0 : -1}
            onClick={handleLogout}
            className="erp-side-theme"
          >
            <Icon name="logOut" size={16} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
