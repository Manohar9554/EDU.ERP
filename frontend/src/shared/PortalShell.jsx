import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/authUtils';
import BrandLogo from './BrandLogo';
import Icon from './icons';
import { useColorScheme } from './theme';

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
  bottomAriaLabel,
  sidebarGroups = [],
  bottomItems = [],
  mobileActions = null,
  footerName,
  footerMeta,
  initials,
  children,
}) {
  const { user, logout } = useAuth();
  const { resolved: theme, toggle: toggleTheme } = useColorScheme();
  const location = useLocation();
  const navigate = useNavigate();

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
        <button
          type="button"
          onClick={goHome}
          className="erp-mobile-brand"
          aria-label={mobileHomeLabel}
        >
          <BrandLogo />
          <span className="erp-brand-copy">
            <span className="erp-brand-name">EDU.ERP</span>
            <span className="erp-brand-sub">{brandSub}</span>
          </span>
        </button>

        <div className="erp-mobile-actions">
          {mobileActions}
          <button
            type="button"
            onClick={toggleTheme}
            aria-pressed={theme === 'dark'}
            aria-label={nextThemeLabel}
            className="erp-icon-btn"
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
          </button>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Sign out"
            className="erp-icon-btn"
          >
            <Icon name="logOut" size={16} />
          </button>
        </div>
      </header>

      <div className="erp-layout">
        <aside className="erp-sidebar-desktop" aria-label={sidebarAriaLabel}>
          <div className="erp-sidebar__inner">
            <div className="erp-sidebar__brand">
              <button
                type="button"
                onClick={goHome}
                className="erp-sidebar__brand-btn"
                aria-label={mobileHomeLabel}
              >
                <BrandLogo />
                <span className="erp-brand-copy">
                  <span className="erp-brand-name">EDU.ERP</span>
                  <span className="erp-brand-sub">{brandSub}</span>
                </span>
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
                          onClick={item.onClick}
                          aria-current={item.active ? 'page' : undefined}
                          className={`erp-side-item ${item.active ? 'is-active' : ''}`}
                        >
                          <span className="erp-side-item__icon">
                            <Icon name={item.icon} size={18} />
                          </span>
                          <span className="truncate">{item.label}</span>
                          {item.badge ? <span className="ntf-nav-badge">{item.badge}</span> : null}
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
          {children}
        </main>
      </div>

      <nav className="erp-bottom-nav" aria-label={bottomAriaLabel}>
        <ul className="erp-bottom-nav__list">
          {bottomItems.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                onClick={item.onClick}
                aria-current={item.active ? 'page' : undefined}
                className={`erp-bottom-tab ${item.active ? 'is-active' : ''}`}
                aria-label={item.mobileLabel && item.mobileLabel !== item.label ? item.label : undefined}
              >
                <span className="erp-bottom-tab__icon">
                  <Icon name={item.icon} size={18} />
                </span>
                <span className="erp-bottom-tab__label">{item.mobileLabel || item.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
