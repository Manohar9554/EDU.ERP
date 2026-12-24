import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/authUtils';
import { loadHodScoresQueue } from '../../lib/hodApi';
import ChangePasswordDialog from '../../shared/ChangePasswordDialog';
import ErrorBoundary from '../../shared/ErrorBoundary';
import PortalShell from '../../shared/PortalShell';

export default function HodPortalShell() {
  const { user, hasPermission } = useAuth();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [pendingScoresCount, setPendingScoresCount] = useState(0);
  const navigate = useNavigate();
  const location = useLocation();
  const canVerifyScores = hasPermission('scores:verify');

  useEffect(() => {
    if (!canVerifyScores) return undefined;
    let cancelled = false;
    loadHodScoresQueue({ status: 'ACTION', limit: 1 })
      .then((payload) => {
        if (cancelled) return;
        const s = payload?.summary || {};
        setPendingScoresCount(Number(s.submitted || 0) + Number(s.returned || 0));
      })
      .catch(() => {
        // non-blocking badge count
      });
    return () => {
      cancelled = true;
    };
  }, [canVerifyScores, location.pathname]);

  const navItems = [
    { path: '/hod', label: 'Dashboard', icon: 'grid', visible: hasPermission('analytics:hod:read') },
    {
      path: '/hod/subjects',
      label: 'Subjects',
      mobileLabel: 'Subjects',
      icon: 'book',
      visible: hasPermission('allocation:read'),
    },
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
      icon: 'folder',
      visible: hasPermission('drive:read'),
    },
    {
      path: '/hod/scores',
      label: 'Marks Verification',
      mobileLabel: 'Scores',
      icon: 'trophy',
      badge: pendingScoresCount > 0 ? pendingScoresCount : null,
      badgeTone: 'warn',
      visible: canVerifyScores,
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
