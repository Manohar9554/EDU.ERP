import { useId, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { defaultRouteForRole, useAuth } from '../context/authUtils';
import BrandLogo from '../shared/BrandLogo';
import Button from '../shared/Button';
import Icon from '../shared/icons';
import { useColorScheme } from '../shared/theme';
import './LoginPage.css';

const STORY_POINTS = [
  {
    title: 'Role-aware access',
    detail: 'Every portal opens with exactly the permissions it needs.',
  },
  {
    title: 'Attendance in one pass',
    detail: 'Live QR sessions, manual roll call, and defaulters in a single view.',
  },
  {
    title: 'A record you can trust',
    detail: 'Department actions stay audited and scoped to your campus.',
  },
];

function resolvePostLoginTarget(user, fromPath) {
  if (!fromPath || fromPath === '/login' || fromPath === '/') {
    return defaultRouteForRole(user.role);
  }
  if (fromPath.startsWith('/admin') && !user.permissions?.includes('admin:overview:read')) {
    return defaultRouteForRole(user.role);
  }
  if (fromPath.startsWith('/student') && user.role !== 'STUDENT') {
    return defaultRouteForRole(user.role);
  }
  if (fromPath.startsWith('/hod') && user.role !== 'HOD') {
    return defaultRouteForRole(user.role);
  }
  if (fromPath.startsWith('/faculty') && user.role !== 'FACULTY') {
    return defaultRouteForRole(user.role);
  }
  if (fromPath.startsWith('/portal') && user.role !== 'PRINCIPAL') {
    return defaultRouteForRole(user.role);
  }
  return fromPath;
}

export default function LoginPage() {
  const { status, user, login } = useAuth();
  const { resolved: theme, toggle: toggleTheme } = useColorScheme();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const emailId = useId();
  const passId = useId();

  if (status === 'authenticated' && user) {
    const dest = resolvePostLoginTarget(user, location.state?.from?.pathname);
    return <Navigate to={dest} replace />;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!email.trim() || !password) {
      setError('Enter your email or enrollment number and password.');
      return;
    }

    setSubmitting(true);
    try {
      const signedInUser = await login(email.trim(), password);
      const target = resolvePostLoginTarget(signedInUser, location.state?.from?.pathname);
      navigate(target, { replace: true });
    } catch (err) {
      setError(err?.message || 'Unable to sign in. Please check your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const nextThemeLabel = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

  return (
    <div className="login-page" data-theme={theme}>
      <header className="login-topbar">
        <Link to="/" className="login-brand" aria-label="EDU.ERP home">
          <BrandLogo />
          <span className="login-brand__copy">
            <span className="login-brand__name">EDU.ERP</span>
            <span className="login-brand__sub">Academic Portal</span>
          </span>
        </Link>

        <div className="login-topbar__actions">
          <Link to="/" className="erp-btn erp-btn--ghost login-back-btn" aria-label="Back to home">
            <Icon name="arrowLeft" size={15} />
            <span>Back to home</span>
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
              Campus workspace
            </p>
            <p className="login-story__title">
              Run the academic day with a calmer, clearer workspace.
            </p>
            <p className="login-story__copy">
              Attendance, internal marks, timetables, and study material — one
              role-aware system, from the first bell to the final result.
            </p>
          </div>

          <ul className="login-story__points">
            {STORY_POINTS.map((point) => (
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
            <span className="login-story__chip">Audited by design</span>
            <span className="login-story__chip">Department-scoped</span>
            <span className="login-story__chip">Light &amp; dark ready</span>
          </div>
        </aside>

        <section className="login-card" aria-labelledby="login-heading">
          <div className="login-head">
            <p className="erp-eyebrow">Secure sign in</p>
            <h1 id="login-heading" className="login-title">
              Sign in to EDU.ERP
            </h1>
            <p className="login-sub">
              Use your institutional account to access your role workspace.
            </p>
          </div>

          {error && (
            <div className="login-alert" role="alert">
              <span className="login-alert__icon" aria-hidden="true">
                <Icon name="alert" size={15} />
              </span>
              <span>{error}</span>
            </div>
          )}

          <form className="login-form" onSubmit={handleSubmit} noValidate>
            <div className="login-field">
              <label htmlFor={emailId} className="login-label">
                Email or enrollment number
              </label>
              <input
                id={emailId}
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@college.edu or 24032211046"
                className="login-input"
                required
              />
            </div>

            <div className="login-field">
              <label htmlFor={passId} className="login-label">
                Password
              </label>
              <div className="login-password-wrap">
                <input
                  id={passId}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="login-input login-input--password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="login-password-toggle"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  <Icon name={showPassword ? 'eyeOff' : 'eye'} size={15} />
                </button>
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              loading={submitting}
              loadingLabel="Signing in..."
              className="login-submit"
            >
              <span>Sign in</span>
              <Icon name="arrowRight" size={16} />
            </Button>
          </form>

          <p className="login-foot">
            Access is governed by institutional role-based permissions. Contact IT
            administration if your account needs provisioning.
          </p>
        </section>
      </main>
    </div>
  );
}
