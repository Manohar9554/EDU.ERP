import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import { defaultRouteForRole, useAuth } from './context/authUtils';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import LoginPage from './pages/LoginPage';
import RolePortalLanding from './pages/RolePortalLanding';
import HodDashboard from './pages/hod/HodDashboard';
import HodPortalShell from './pages/hod/HodPortalShell';
import FacultyAccounts from './pages/hod/FacultyAccounts';
import Assignments from './pages/hod/Assignments';
import SubjectsOverview from './pages/hod/SubjectsOverview';
import HodAttendance from './pages/hod/HodAttendance';
import HodScoresVerification from './pages/hod/HodScoresVerification';
import Timetable from './pages/hod/Timetable';
import FacultyPortalShell from './pages/faculty/FacultyPortalShell';
import FacultyAttendance from './pages/faculty/FacultyAttendance';
import FacultyScores from './pages/faculty/FacultyScores';
import FacultyMaterials from './pages/faculty/FacultyMaterials';
import AdminAcademics from './pages/admin/AdminAcademics';
import AdminAllocations from './pages/admin/AdminAllocations';
import AdminAuditLogs from './pages/admin/AdminAuditLogs';
import AdminLayout from './pages/admin/AdminLayout';
import AdminOverview from './pages/admin/AdminOverview';
import AdminUsersRbac from './pages/admin/AdminUsersRbac';
import StudentPortalShell from './pages/student/StudentPortalShell';
import './App.css';

function SignInRoute() {
  const { status, user } = useAuth();
  if (status === 'checking') {
    return (
      <div className="erp-page" aria-busy="true" aria-label="Checking session">
        <div className="erp-skel h-10 max-w-xs" />
        <div className="erp-skel h-40" />
      </div>
    );
  }
  if (status === 'authenticated' && user) {
    return <Navigate to={defaultRouteForRole(user.role)} replace />;
  }
  return <LoginPage />;
}

function RedirectToSignIn() {
  const location = useLocation();
  return <Navigate to="/" replace state={location.state} />;
}

function RoleHomeRedirect() {
  const { status, user } = useAuth();
  if (status === 'checking') {
    return (
      <div className="erp-page" aria-busy="true" aria-label="Checking session">
        <div className="erp-skel h-10 max-w-xs" />
        <div className="erp-skel h-40" />
      </div>
    );
  }
  if (status !== 'authenticated' || !user) {
    return <Navigate to="/" replace />;
  }
  return <Navigate to={defaultRouteForRole(user.role)} replace />;
}

export default function App() {
  const { status, user } = useAuth();

  useEffect(() => {
    if (status === 'unauthenticated') {
      document.title = 'Sign in · EDU.ERP';
    } else if (user?.role === 'SUPER_ADMIN') {
      document.title = 'Admin Console · EDU.ERP';
    } else if (user?.role === 'HOD') {
      document.title = 'HOD Portal · EDU.ERP';
    } else if (user?.role === 'FACULTY') {
      document.title = 'Faculty Portal · EDU.ERP';
    } else if (user?.role === 'STUDENT') {
      document.title = 'Student Portal · EDU.ERP';
    }
  }, [status, user]);

  return (
    <Routes>
      <Route path="/" element={<SignInRoute />} />
      <Route path="/login" element={<RedirectToSignIn />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/overview" element={<Navigate to="/" replace />} />

      <Route
        path="/admin"
        element={
          <ProtectedRoute requiredPermission="admin:overview:read">
            <AdminLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<AdminOverview />} />
        <Route
          path="academics"
          element={
            <ProtectedRoute requiredPermission="program:read">
              <AdminAcademics />
            </ProtectedRoute>
          }
        />
        <Route
          path="users"
          element={
            <ProtectedRoute requiredPermission="user:read">
              <AdminUsersRbac />
            </ProtectedRoute>
          }
        />
        <Route
          path="allocations"
          element={
            <ProtectedRoute requiredPermission="allocation:read">
              <AdminAllocations />
            </ProtectedRoute>
          }
        />
        <Route
          path="audit-logs"
          element={
            <ProtectedRoute requiredPermission="audit:read">
              <AdminAuditLogs />
            </ProtectedRoute>
          }
        />
      </Route>

      <Route
        path="/student/*"
        element={
          <ProtectedRoute allowedRoles={['STUDENT']}>
            <StudentPortalShell />
          </ProtectedRoute>
        }
      />

      <Route
        path="/hod"
        element={
          <ProtectedRoute allowedRoles={['HOD']}>
            <HodPortalShell />
          </ProtectedRoute>
        }
      >
        <Route
          index
          element={
            <ProtectedRoute requiredPermission="analytics:hod:read">
              <HodDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="subjects"
          element={
            <ProtectedRoute requiredPermission="allocation:read">
              <SubjectsOverview />
            </ProtectedRoute>
          }
        />
        <Route
          path="faculty"
          element={
            <ProtectedRoute requiredPermission="user:read">
              <FacultyAccounts />
            </ProtectedRoute>
          }
        />
        <Route
          path="assignments"
          element={
            <ProtectedRoute requiredPermission="allocation:read">
              <Assignments />
            </ProtectedRoute>
          }
        />
        <Route
          path="attendance"
          element={
            <ProtectedRoute requiredPermission="attendance:read">
              <HodAttendance />
            </ProtectedRoute>
          }
        />
        <Route
          path="timetable"
          element={
            <ProtectedRoute requiredPermission="timetable:read">
              <Timetable />
            </ProtectedRoute>
          }
        />
        <Route
          path="materials"
          element={
            <ProtectedRoute requiredPermission="drive:read">
              <FacultyMaterials mode="hod" />
            </ProtectedRoute>
          }
        />
        <Route
          path="scores"
          element={
            <ProtectedRoute requiredPermission="scores:verify">
              <HodScoresVerification />
            </ProtectedRoute>
          }
        />
      </Route>

      <Route
        path="/faculty"
        element={
          <ProtectedRoute allowedRoles={['FACULTY']}>
            <FacultyPortalShell />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/faculty/attendance" replace />} />
        <Route
          path="attendance"
          element={
            <ProtectedRoute requiredPermission="attendance:mark">
              <FacultyAttendance key="attendance" view="attendance" />
            </ProtectedRoute>
          }
        />
        <Route
          path="sessions"
          element={
            <ProtectedRoute requiredPermission="attendance:mark">
              <FacultyAttendance key="sessions" view="sessions" />
            </ProtectedRoute>
          }
        />
        <Route
          path="scores"
          element={
            <ProtectedRoute requiredPermission="scores:manage">
              <FacultyScores />
            </ProtectedRoute>
          }
        />
        <Route
          path="materials"
          element={
            <ProtectedRoute requiredPermission="drive:manage">
              <FacultyMaterials />
            </ProtectedRoute>
          }
        />
      </Route>

      <Route
        path="/portal"
        element={
          <ProtectedRoute allowedRoles={['PRINCIPAL']}>
            <RolePortalLanding />
          </ProtectedRoute>
        }
      />

      <Route path="*" element={<RoleHomeRedirect />} />
    </Routes>
  );
}
