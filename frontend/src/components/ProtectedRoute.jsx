import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { defaultRouteForRole, useAuth } from '../context/authUtils';
import Icon from '../shared/icons';

function AuthLoadingShell() {
  return (
    <div className="erp-page" aria-busy="true" aria-label="Verifying session">
      <div className="erp-skel h-10 max-w-xs" />
      <div className="erp-skel h-32" />
      <div className="erp-skel h-64" />
    </div>
  );
}

export default function ProtectedRoute({ children, allowedRoles = null, requiredPermission = null }) {
  const { status, user, hasPermission } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  if (status === 'checking') {
    return <AuthLoadingShell />;
  }

  if (status !== 'authenticated' || !user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  const roleAllowed = !allowedRoles || allowedRoles.includes(user.role);
  const permAllowed = !requiredPermission || hasPermission(requiredPermission);

  if (!roleAllowed || !permAllowed) {
    return (
      <div className="erp-page">
        <div className="erp-card max-w-lg mx-auto my-8 text-center grid justify-items-center gap-4">
          <span className="w-11 h-11 rounded-[var(--radius-control)] bg-[var(--bad-bg)] text-[var(--bad-fg)] grid place-items-center">
            <Icon name="shield" size={20} />
          </span>
          <div className="grid gap-1">
            <h1 className="erp-section-title">Access restricted</h1>
            <p className="text-[14px] leading-[22px] text-[var(--ink-secondary)] m-0">
              Your role ({user.roleName || user.role}) does not have permission to open this workspace.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate(defaultRouteForRole(user.role), { replace: true })}
            className="min-h-[40px] px-4 rounded-[var(--radius-control)] bg-[var(--accent)] text-[var(--accent-on)] text-[13px] font-semibold border-0 cursor-pointer"
          >
            Go to your workspace
          </button>
        </div>
      </div>
    );
  }

  return children;
}
