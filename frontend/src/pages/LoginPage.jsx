import { useId, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { defaultRouteForRole, useAuth } from '../context/authUtils';
import Icon from '../shared/icons';
import { useColorScheme } from '../shared/theme';
import './LoginPage.css';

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
      setError('Enter your institutional email and password.');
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
        <Link to="/" className="flex items-center gap-3 no-underline">
          <span className="erp-brand-mark" aria-hidden="true">
            E
          </span>
          <div className="grid">
            <span className="text-[15px] font-semibold tracking-tight text-[var(--ink-primary)] leading-[20px]">
              EDU.ERP
            </span>
            <span className="text-[12px] leading-[16px] text-[var(--ink-muted)]">
              MPICS College Portal
            </span>
          </div>
        </Link>

        <div className="login-topbar__actions">
          <Link to="/" className="login-back-btn">
            <Icon name="arrowLeft" size={15} />
            <span>Back to home</span>
          </Link>
          <button
            type="button"
            onClick={toggleTheme}
            aria-pressed={theme === 'dark'}
            aria-label={nextThemeLabel}
            className="erp-mobile-theme"
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
          </button>
        </div>
      </header>

      <main className="login-center">
        <section className="login-card" aria-labelledby="login-heading">
          <div className="login-head">
            <h1 id="login-heading" className="login-title">
              Sign in to EDU.ERP
            </h1>
            <p className="login-sub">
              Use your institutional account to access your role workspace.
            </p>
          </div>

          {error && (
            <div className="login-alert" role="alert">
              <span className="shrink-0 mt-0.5">
                <Icon name="alert" size={16} />
              </span>
              <span>{error}</span>
            </div>
          )}

          <form className="login-form" onSubmit={handleSubmit} noValidate>
            <div className="login-field">
              <label htmlFor={emailId} className="login-label">
                Email address
              </label>
              <input
                id={emailId}
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@mpics.edu.in"
                className="login-input"
                required
              />
            </div>

            <div className="login-field">
              <label htmlFor={passId} className="login-label">
                Password
              </label>
              <input
                id={passId}
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="login-input"
                required
              />
            </div>

            <button type="submit" className="login-submit" disabled={submitting}>
              {submitting ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <p className="login-foot">
            Access is governed by institutional role-based permissions. Contact IT administration if your account needs provisioning.
          </p>
        </section>
      </main>
    </div>
  );
}
