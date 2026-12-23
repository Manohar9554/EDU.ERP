import { Suspense, useCallback, useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/authUtils';
import { STUDENT_PROFILE } from '../../data/studentProfile';
import { MODELS, getModelById } from '../../modules/registry';
import { loadStudentProfile } from '../../lib/studentApi';
import HomeHub from '../HomeHub';
import ChangePasswordDialog from '../../shared/ChangePasswordDialog';
import ErrorBoundary from '../../shared/ErrorBoundary';
import Icon from '../../shared/icons';
import ModulePlaceholder from '../../shared/ModulePlaceholder';
import PortalShell from '../../shared/PortalShell';
import NotificationCenter from '../../models/Notifications/NotificationCenter';
import '../../App.css';

function parseLegacyHashModel(hash = '') {
  const match = String(hash || '').match(/^#model=([a-z0-9-]+)$/i);
  if (!match) return null;
  return getModelById(match[1]) ? match[1] : null;
}

function parseStudentRouteModel(pathname = '') {
  const trimmed = String(pathname || '').replace(/\/+$/, '');
  if (!trimmed || trimmed === '/student') {
    return { model: null, invalid: false };
  }
  if (!trimmed.startsWith('/student/')) {
    return { model: null, invalid: true };
  }
  const slug = trimmed.slice('/student/'.length);
  if (!slug || slug.includes('/')) {
    return { model: null, invalid: true };
  }
  const model = getModelById(slug);
  return { model, invalid: !model };
}

function ModelFallback() {
  return (
    <div className="erp-page" aria-busy="true" aria-label="Loading module">
      <div className="erp-skel h-10 max-w-xs" />
      <div className="erp-skel h-24" />
      <div className="erp-skel h-72" />
    </div>
  );
}

export default function StudentPortalShell() {
  const location = useLocation();
  const [profile, setProfile] = useState(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const { user } = useAuth();
  const navigate = useNavigate();

  const legacyModelId = parseLegacyHashModel(location.hash);
  const { model: activeModel, invalid: isInvalidRoute } = parseStudentRouteModel(location.pathname);
  const displayName = user?.name || profile?.name || STUDENT_PROFILE.name;
  const programLabel = profile?.programName || STUDENT_PROFILE.program;
  const academicYearLabel = profile?.academicYear
    ? `Academic Year ${profile.academicYear}`
    : STUDENT_PROFILE.academicYear;
  const initials = displayName
    .replace(/\([^)]*\)/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  useEffect(() => {
    let cancelled = false;
    loadStudentProfile()
      .then((student) => {
        if (!cancelled) setProfile(student);
      })
      .catch(() => {
        // The mock chrome profile remains as a fallback; module data still
        // surfaces its own API errors with a retry action.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    document.title = activeModel ? `${activeModel.title} · EDU.ERP` : 'EDU.ERP — Student Portal';
  }, [activeModel]);

  const openModel = useCallback(
    (id) => {
      if (!getModelById(id)) {
        navigate('/student');
        return;
      }
      const nextPath = `/student/${id}`;
      if (location.pathname !== nextPath || location.hash) {
        navigate(nextPath);
      }
    },
    [location.hash, location.pathname, navigate]
  );

  const goHome = useCallback(() => {
    if (location.pathname !== '/student' || location.hash) {
      navigate('/student');
    }
  }, [location.hash, location.pathname, navigate]);

  if (legacyModelId) {
    return <Navigate to={`/student/${legacyModelId}`} replace />;
  }

  if (isInvalidRoute) {
    return <Navigate to="/student" replace />;
  }

  const ActiveComponent = activeModel?.component || null;

  const workspaceItems = [
    {
      key: 'hub',
      label: 'Hub',
      icon: 'grid',
      active: !activeModel,
      onClick: goHome,
    },
    {
      key: 'notifications',
      label: 'Notifications',
      icon: 'bell',
      active: false,
      badge: unreadCount > 0 ? unreadCount : null,
      onClick: () => setNotifOpen(true),
    },
    {
      key: 'password',
      label: 'Change password',
      icon: 'lock',
      active: false,
      onClick: () => setPasswordOpen(true),
    },
  ];

  const moduleItems = MODELS.map((mod) => ({
    key: mod.id,
    label: mod.title,
    mobileLabel: mod.mobileTitle,
    icon: mod.icon,
    active: activeModel?.id === mod.id,
    onClick: () => openModel(mod.id),
  }));

  return (
    <>
      <PortalShell
        brandSub={programLabel}
        homePath="/student"
        mobileHomeLabel="Go to Student Workspace Hub"
        sidebarAriaLabel="Sidebar"
        bottomAriaLabel="Portal navigation"
        sidebarGroups={[
          { label: 'Workspace', items: workspaceItems },
          { label: 'Modules', items: moduleItems },
        ]}
        bottomItems={[
          {
            key: 'hub',
            label: 'Hub',
            icon: 'grid',
            active: !activeModel,
            onClick: goHome,
          },
          ...moduleItems,
        ]}
        mobileActions={
          <>
            <div className="ntf-mobile-wrap">
              <button
                type="button"
                onClick={() => setNotifOpen(true)}
                aria-label={`Notifications (${unreadCount} unread)`}
                className="erp-icon-btn"
              >
                <Icon name="bell" size={16} />
              </button>
              {unreadCount > 0 && <span className="ntf-mobile-dot" aria-hidden="true" />}
            </div>
            <button
              type="button"
              onClick={() => setPasswordOpen(true)}
              aria-label="Change password"
              className="erp-icon-btn"
            >
              <Icon name="lock" size={16} />
            </button>
          </>
        }
        footerName={displayName}
        footerMeta={academicYearLabel}
        initials={initials || STUDENT_PROFILE.initials}
      >
        {!activeModel ? (
          <HomeHub onOpenModel={openModel} />
        ) : (
          <ErrorBoundary key={activeModel.id} onBack={goHome}>
            <Suspense fallback={<ModelFallback />}>
              {ActiveComponent ? (
                <ActiveComponent />
              ) : (
                <ModulePlaceholder module={activeModel} onBack={goHome} />
              )}
            </Suspense>
          </ErrorBoundary>
        )}
      </PortalShell>

      <NotificationCenter
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        onOpenModel={openModel}
        onUnreadChange={setUnreadCount}
      />

      <ChangePasswordDialog open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </>
  );
}
