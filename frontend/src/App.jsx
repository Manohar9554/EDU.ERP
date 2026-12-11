import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import { defaultRouteForRole, useAuth } from './context/authUtils';
import LoginPage from './pages/LoginPage';
import RolePortalLanding from './pages/RolePortalLanding';
import AdminAcademics from './pages/admin/AdminAcademics';
import AdminAllocations from './pages/admin/AdminAllocations';
import AdminLayout from './pages/admin/AdminLayout';
import AdminOverview from './pages/admin/AdminOverview';
import AdminUsersRbac from './pages/admin/AdminUsersRbac';
import StudentPortalShell from './pages/student/StudentPortalShell';
import './App.css';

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
    return <Navigate to="/login" replace />;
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
    }
  }, [status, user]);

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<RoleHomeRedirect />} />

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
        path="/portal"
        element={
          <ProtectedRoute allowedRoles={['PRINCIPAL', 'HOD', 'FACULTY']}>
            <RolePortalLanding />
          </ProtectedRoute>
        }
      />

      <Route path="*" element={<RoleHomeRedirect />} />
    </Routes>
  );
}
