import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/authUtils';
import ChangePasswordDialog from '../../shared/ChangePasswordDialog';
import ErrorBoundary from '../../shared/ErrorBoundary';
import Icon from '../../shared/icons';
import PortalShell from '../../shared/PortalShell';
import './admin.css';

export default function AdminLayout() {
  const { user, hasPermission, hasAnyPermission } = useAuth();
  const [passwordOpen, setPasswordOpen] = useState(false);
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
      mobileLabel: 'Users',
      icon: 'users',
      visible: hasAnyPermission(['user:read', 'rbac:read']),
    },
    {
      path: '/admin/allocations',
      label: 'Allocations',
      icon: 'layers',
      visible: hasPermission('allocation:read'),
    },
    {
      path: '/admin/audit-logs',
      label: 'Audit Logs',
      mobileLabel: 'Audit',
      icon: 'shield',
      visible: hasPermission('audit:read'),
    },
  ].filter((item) => item.visible);

  const isRouteActive = (path) =>
    path === '/admin' ? location.pathname === '/admin' : location.pathname.startsWith(path);

  const shellItems = navItems.map((item) => ({
    key: item.path,
    label: item.label,
    mobileLabel: item.mobileLabel,
    icon: item.icon,
    active: isRouteActive(item.path),
    onClick: () => {
      if (location.pathname !== item.path || location.search) {
        navigate(item.path);
      }
    },
  }));

  const initials = (user?.name || 'AD')
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  const accountItems = [
    {
      key: 'password',
      label: 'Change password',
      icon: 'lock',
      active: false,
      onClick: () => setPasswordOpen(true),
    },
  ];

  return (
    <>
      <PortalShell
        brandSub="Admin Console"
        homePath="/admin"
        mobileHomeLabel="Go to Admin Overview"
        sidebarAriaLabel="Admin sidebar"
        bottomAriaLabel="Admin mobile navigation"
        sidebarGroups={[
          { label: 'Administration', items: shellItems },
          { label: 'Account', items: accountItems },
        ]}
        bottomItems={shellItems}
        mobileActions={
          <button
            type="button"
            onClick={() => setPasswordOpen(true)}
            aria-label="Change password"
            className="erp-icon-btn"
          >
            <Icon name="lock" size={16} />
          </button>
        }
        footerName={user?.name || 'Admin'}
        footerMeta={user?.roleName || user?.role || 'Admin'}
        initials={initials || 'AD'}
      >
        <ErrorBoundary key={location.pathname} onBack={() => navigate('/admin')}>
          <Outlet />
        </ErrorBoundary>
      </PortalShell>

      <ChangePasswordDialog open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </>
  );
}
