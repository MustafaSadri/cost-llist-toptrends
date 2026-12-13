import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Container, Lock, Plane, Search } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { ErrorBox, Spinner } from '../components/ui.jsx';

export default function LoginPage() {
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);

  if (user) return <Navigate to={location.state?.from || '/'} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const r = await api('/auth/login', { method: 'POST', body: { email, password } });
      setUser(r.user);
      navigate(location.state?.from || '/', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-slate-900 p-12 text-white lg:flex lg:flex-col">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-600/30 blur-3xl" />
        <div className="absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-sky-500/20 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="h-9 w-9" />
          <span className="text-lg font-semibold">Cost List Top Trends</span>
        </div>
        <div className="relative mt-auto max-w-md">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight">Every product cost, found in a second.</h1>
          <p className="mt-4 text-slate-300">Live prices from the TopTrend24 cost list, with history, comparisons and analytics.</p>
          <ul className="mt-8 space-y-3 text-sm text-slate-300">
            <li className="flex items-center gap-3"><Search className="h-4 w-4 text-brand-300" />Instant search with autocomplete</li>
            <li className="flex items-center gap-3"><Plane className="h-4 w-4 text-sky-300" />Cargo prices…</li>
            <li className="flex items-center gap-3"><Container className="h-4 w-4 text-amber-300" />…and Container prices, always kept separate</li>
          </ul>
        </div>
      </div>
      <div className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <img src="/favicon.svg" alt="" className="h-9 w-9" />
            <span className="text-lg font-semibold">Cost List Top Trends</span>
          </div>
          <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
          <p className="mt-1 text-sm text-slate-500">Use the account your administrator created for you.</p>
          <div className="mt-8 space-y-4">
            <div><label className="label" htmlFor="email">Email</label>
              <input id="email" className="input h-11" type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            <div><label className="label" htmlFor="password">Password</label>
              <input id="password" className="input h-11" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            <ErrorBox error={error} />
            <button type="submit" className="btn-primary h-11 w-full" disabled={pending}>
              {pending ? <Spinner /> : <Lock className="h-4 w-4" />} Sign in
            </button>
          </div>
          <p className="mt-6 text-center text-xs text-slate-400">Forgot your password? Ask an administrator to reset it.</p>
        </form>
      </div>
    </div>
  );
}
