import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  apiFetch,
  clearAccessToken,
  refreshSessionToken,
  SESSION_EXPIRED_EVENT,
  setAccessToken,
} from '../lib/api';
import { AuthContext } from './authUtils';

export function AuthProvider({ children }) {
  const [state, setState] = useState({
    status: 'checking',
    user: null,
  });

  // Drop stale authenticated state as soon as the refresh token is no longer
  // valid, so ProtectedRoute redirects to the login page instead of leaving
  // the user in a shell where every API call fails.
  useEffect(() => {
    const handleSessionExpired = () => {
      clearAccessToken();
      setState({ status: 'unauthenticated', user: null });
    };

    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function restoreSession() {
      try {
        const data = await refreshSessionToken();
        if (!cancelled) {
          setState({ status: 'authenticated', user: data.user });
        }
      } catch {
        if (!cancelled) {
          clearAccessToken();
          setState({ status: 'unauthenticated', user: null });
        }
      }
    }
    restoreSession();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (email, password) => {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { email, password },
      skipRefresh: true,
    });
    setAccessToken(data.accessToken);
    setState({ status: 'authenticated', user: data.user });
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST', skipRefresh: true });
    } catch {
      // Clear local session state even if network call fails.
    } finally {
      clearAccessToken();
      setState({ status: 'unauthenticated', user: null });
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const data = await apiFetch('/api/auth/me');
    setState({ status: 'authenticated', user: data.user });
    return data.user;
  }, []);

  const hasPermission = useCallback(
    (perm) => Boolean(state.user?.permissions?.includes(perm)),
    [state.user]
  );

  const hasAnyPermission = useCallback(
    (perms) => perms.some((perm) => state.user?.permissions?.includes(perm)),
    [state.user]
  );

  const value = useMemo(
    () => ({
      status: state.status,
      user: state.user,
      login,
      logout,
      refreshUser,
      hasPermission,
      hasAnyPermission,
    }),
    [state.status, state.user, login, logout, refreshUser, hasPermission, hasAnyPermission]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
