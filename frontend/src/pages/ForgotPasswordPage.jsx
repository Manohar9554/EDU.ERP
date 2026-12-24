import { Link, Navigate } from 'react-router-dom';
import { defaultRouteForRole, useAuth } from '../context/authUtils';
import BrandLogo, { BrandWordmark } from '../shared/BrandLogo';
import Icon from '../shared/icons';
import { useColorScheme } from '../shared/theme';
import './LoginPage.css';

const HELP_POINTS = [
  {
    title: 'Students',
    detail: 'Reach out to your department HOD or class coordinator to reset your password.',
  },
  {
    title: 'Faculty & HOD',
    detail: 'Contact IT administration (Admin) to issue a new password.',
  },
  {
    title: 'Already signed in?',
    detail: 'Students and staff can update their password anytime from Change password in the sidebar.',
  },
];

export default function ForgotPasswordPage() {
  const { status, user } = useAuth();
  const { resolved: theme, toggle: toggleTheme } = useColorScheme();

  if (status === 'authenticated' && user) {
    return <Navigate to={defaultRouteForRole(user.role)} replace />;
  }

  const nextThemeLabel = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

  return (
    <div className="login-page" data-theme={theme}>
      <header className="login-topbar">
        <Link to="/" className="login-brand" aria-label="Back to EDU.ERP sign in">
          <BrandLogo />
          <span className="login-brand__copy">
            <BrandWordmark className="login-brand__name" />
            <span className="login-brand__sub">Academic Portal</span>
          </span>
        </Link>

        <div className="login-topbar__actions">
          <Link to="/" className="erp-btn erp-btn--ghost" aria-label="Back to sign in">
            <Icon name="arrowLeft" size={15} />
            <span>Back to sign in</span>
          </Link>
          <button
            type="button"
            onClick={toggleTheme}
            aria-pressed={theme === 'dark'}
            aria-label={nextThemeLabel}
            className="erp-icon-btn"
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
          </button>
        </div>
      </header>

      <main className="login-stage">
        <aside className="login-story">
          <div className="login-story__top">
            <p className="login-story__eyebrow">
              <span className="login-story__dot" />
              Account support
            </p>
            <p className="login-story__title">
              Password recovery is handled by your campus admin.
            </p>
            <p className="login-story__copy">
              Automated email reset links are planned for a future release. For now,
              password resets are verified and issued manually.
            </p>
          </div>

          <ul className="login-story__points">
            {HELP_POINTS.map((point) => (
              <li key={point.title}>
                <span className="login-story__check" aria-hidden="true">
                  <Icon name="checkCircle" size={14} />
                </span>
                <span>
                  <strong>{point.title}</strong>
                  <span>{point.detail}</span>
                </span>
              </li>
            ))}
          </ul>

          <div className="login-story__footer">
            <span className="login-story__chip">Email reset · Coming soon</span>
            <span className="login-story__chip">Admin-verified</span>
          </div>
        </aside>

        <section className="login-card" aria-labelledby="forgot-heading">
          <span className="login-state-badge is-neutral" aria-hidden="true">
            <Icon name="lock" size={18} />
          </span>

          <div className="login-head">
            <p className="erp-eyebrow">Coming soon</p>
            <h1 id="forgot-heading" className="login-title">
              Password reset isn&apos;t enabled yet
            </h1>
            <p className="login-sub">
              Self-service email password reset will be added later. To regain access right
              now, please ask your <strong>HOD</strong> or <strong>IT administrator</strong> to
              reset your password from the Admin Console.
            </p>
          </div>

          <div className="login-form">
            <Link to="/" className="erp-btn erp-btn--primary login-submit">
              <Icon name="arrowLeft" size={15} />
              <span>Back to sign in</span>
            </Link>
          </div>

          <p className="login-foot">
            Once signed in, you can change your password anytime from your portal sidebar.
          </p>
        </section>
      </main>
    </div>
  );
}
