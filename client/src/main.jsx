import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import '@fontsource-variable/inter';
import './index.css';
import { AuthProvider, RequireAuth } from './lib/auth.jsx';
import { Layout } from './components/Layout.jsx';
import { FullPageSpinner } from './components/ui.jsx';
import SearchPage from './pages/SearchPage.jsx';
import LoginPage from './pages/LoginPage.jsx';

const CalculatorPage = lazy(() => import('./pages/CalculatorPage.jsx'));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage.jsx'));
const AdminSyncPage = lazy(() => import('./pages/AdminSyncPage.jsx'));
const AdminUsersPage = lazy(() => import('./pages/AdminUsersPage.jsx'));
const AdminSettingsPage = lazy(() => import('./pages/AdminSettingsPage.jsx'));
const AccountPage = lazy(() => import('./pages/AccountPage.jsx'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: (count, err) => err?.status >= 500 && count < 2, refetchOnWindowFocus: true },
  },
});

function NotFound() {
  return (
    <div className="py-20 text-center">
      <p className="text-sm font-semibold text-brand-600">404</p>
      <h1 className="mt-2 text-2xl font-semibold">Page not found</h1>
      <Link to="/" className="btn-primary mt-6">Back to search</Link>
    </div>
  );
}

const page = (el, role, needsLogin) => (
  <RequireAuth role={role} needsLogin={needsLogin}>
    <Suspense fallback={<FullPageSpinner />}>{el}</Suspense>
  </RequireAuth>
);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<RequireAuth><Layout /></RequireAuth>}>
              <Route index element={page(<SearchPage />)} />
              <Route path="calculator" element={page(<CalculatorPage />)} />
              <Route path="analytics" element={page(<AnalyticsPage />, 'manager')} />
              <Route path="admin/sync" element={page(<AdminSyncPage />, 'manager')} />
              <Route path="admin/users" element={page(<AdminUsersPage />, 'admin', true)} />
              <Route path="admin/settings" element={page(<AdminSettingsPage />, 'admin')} />
              <Route path="account" element={page(<AccountPage />, 'viewer', true)} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </AuthProvider>
      </BrowserRouter>
      <Toaster richColors position="top-right" closeButton />
    </QueryClientProvider>
  </StrictMode>,
);
