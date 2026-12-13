import { createContext, useContext, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, useLocation } from 'react-router-dom';
import { api, setUnauthorizedHandler } from './api.js';
import { FullPageSpinner } from '../components/ui.jsx';

const AuthContext = createContext(null);
const RANK = { viewer: 1, manager: 2, admin: 3 };

export function AuthProvider({ children }) {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: () => api('/auth/me'), staleTime: 5 * 60_000, retry: 1 });

  useEffect(() => {
    setUnauthorizedHandler(() => qc.setQueryData(['me'], { user: null }));
  }, [qc]);

  const user = me.data?.user ?? null;
  const value = {
    user,
    loading: me.isLoading,
    can: (role) => Boolean(user && RANK[user.role] >= RANK[role]),
    setUser: (u) => qc.setQueryData(['me'], { user: u }),
    logout: async () => {
      await api('/auth/logout', { method: 'POST' }).catch(() => {});
      qc.clear();
      qc.setQueryData(['me'], { user: null });
    },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

export function RequireAuth({ children, role = 'viewer', needsLogin = false }) {
  const { user, loading, can } = useAuth();
  const location = useLocation();
  if (loading) return <FullPageSpinner />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (!can(role) || (needsLogin && user.guest)) return <Navigate to="/" replace />;
  return children;
}
