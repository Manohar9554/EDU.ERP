import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/authUtils';
import ChangePasswordDialog from '../../shared/ChangePasswordDialog';
import ErrorBoundary from '../../shared/ErrorBoundary';
import Icon from '../../shared/icons';
import PortalShell from '../../shared/PortalShell';

export default function HodPortalShell() {
  const { user, hasPermission } = useAuth();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const navItems = [
    { path: '/hod', label: 'Dashboard', icon: 'grid', visible: hasPermission('analytics:hod:read') },
    {
      path: '/hod/faculty',
      label: 'Faculty Accounts',
      mobileLabel: 'Faculty',
      icon: 'users',
      visible: hasPermission('user:read'),
    },
    {
      path: '/hod/assignments',
      label: 'Assignments',
      mobileLabel: 'Assign',
      icon: 'layers',
      visible: hasPermission('allocation:read'),
    },
    { path: '/hod/timetable', label: 'Timetable', icon: 'cal', visible: hasPermission('timetable:read') },
    {
      path: '/hod/attendance',
      label: 'Attendance',
      mobileLabel: 'Attend',
      icon: 'checkCircle',
      visible: hasPermission('attendance:read'),
    },
    {
      path: '/hod/materials',
      label: 'Materials',
      mobileLabel: 'Materials',
      icon: 'book',
      visible: hasPermission('drive:read'),
    },
    {
      path: '/hod/scores',
      label: 'Marks Verification',
      mobileLabel: 'Scores',
      icon: 'trophy',
      visible: hasPermission('scores:verify'),
    },
  ].filter((item) => item.visible);

  const isRouteActive = (path) =>
    path === '/hod' ? location.pathname === '/hod' : location.pathname.startsWith(path);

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

  const initials = (user?.name || 'HOD')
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
        brandSub="HOD Portal"
        homePath="/hod"
        mobileHomeLabel="Go to HOD Dashboard"
        sidebarAriaLabel="HOD sidebar"
        bottomAriaLabel="HOD mobile navigation"
        sidebarGroups={[
          { label: 'Department Workspace', items: shellItems },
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
        footerName={user?.name || 'Head of Department'}
        footerMeta={user?.roleName || user?.role || 'HOD'}
        initials={initials || 'HOD'}
      >
        <ErrorBoundary key={location.pathname} onBack={() => navigate('/hod')}>
          <Outlet />
        </ErrorBoundary>
      </PortalShell>

      <ChangePasswordDialog open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </>
  );
}
