import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/authUtils';
import ChangePasswordDialog from '../../shared/ChangePasswordDialog';
import ErrorBoundary from '../../shared/ErrorBoundary';
import Icon from '../../shared/icons';
import PortalShell from '../../shared/PortalShell';

export default function FacultyPortalShell() {
  const { user, hasPermission } = useAuth();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const navItems = [
    {
      path: '/faculty/attendance',
      label: 'Attendance & QR',
      mobileLabel: 'Attendance',
      icon: 'qr',
      visible: hasPermission('attendance:mark'),
    },
    {
      path: '/faculty/sessions',
      label: 'Recent Sessions',
      mobileLabel: 'Sessions',
      icon: 'clock',
      visible: hasPermission('attendance:mark'),
    },
    {
      path: '/faculty/scores',
      label: 'Internal Scores',
      mobileLabel: 'Scores',
      icon: 'trophy',
      visible: hasPermission('scores:manage'),
    },
    {
      path: '/faculty/materials',
      label: 'Materials',
      icon: 'book',
      visible: hasPermission('drive:manage'),
    },
  ].filter((item) => item.visible);

  const isRouteActive = (path) => location.pathname.startsWith(path);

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

  const initials = (user?.name || 'FAC')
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
        brandSub="Faculty Portal"
        homePath="/faculty/attendance"
        mobileHomeLabel="Go to Faculty Portal"
        sidebarAriaLabel="Faculty sidebar"
        bottomAriaLabel="Faculty mobile navigation"
        sidebarGroups={[
          { label: 'Teaching', items: shellItems },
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
        footerName={user?.name || 'Faculty'}
        footerMeta="Academic Year 2026–27"
        initials={initials || 'FA'}
      >
        <ErrorBoundary key={location.pathname} onBack={() => navigate('/faculty/attendance')}>
          <Outlet />
        </ErrorBoundary>
      </PortalShell>

      <ChangePasswordDialog open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </>
  );
}
