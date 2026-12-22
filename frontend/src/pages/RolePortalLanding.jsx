import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/authUtils';
import Icon from '../shared/icons';
import { useColorScheme } from '../shared/theme';

export default function RolePortalLanding() {
  const { user, logout } = useAuth();
  const { resolved: theme, toggle: toggleTheme } = useColorScheme();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true, state: null });
  };

  return (
    <div className="erp-shell" data-theme={theme}>
      <div className="erp-workspace">
        <section className="erp-page" aria-labelledby="role-portal-heading">
          <header className="erp-page-header">
            <div className="erp-page-header__title-group">
              <h1 id="role-portal-heading" className="erp-page-title">
                {user?.roleName || user?.role} Portal
              </h1>
              <p className="erp-page-meta">Signed in as {user?.name}</p>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={toggleTheme} className="erp-btn erp-btn--secondary">
                <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
                <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
              </button>
              <button type="button" onClick={handleLogout} className="erp-btn erp-btn--secondary">
                <Icon name="logOut" size={16} />
                <span>Sign out</span>
              </button>
            </div>
          </header>

          <div className="erp-card grid gap-4">
            <h2 className="erp-card-title">Assigned Permissions</h2>
            <p className="text-[14px] text-[var(--ink-secondary)] m-0">
              Your dedicated workspace modules will appear here as subsequent role panels are enabled.
            </p>
            <div className="adm-chip-list">
              {(user?.permissions || []).map((perm) => (
                <span key={perm} className="adm-perm-chip">
                  {perm}
                </span>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
