import { createContext, useContext } from 'react';

export const AuthContext = createContext(null);

export function defaultRouteForRole(role) {
  switch (role) {
    case 'SUPER_ADMIN':
      return '/admin';
    case 'STUDENT':
      return '/student';
    case 'PRINCIPAL':
    case 'HOD':
    case 'FACULTY':
      return '/portal';
    default:
      return '/login';
  }
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
