import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  BarChart3, Calculator, ChevronDown, KeyRound, LogOut, Menu, RefreshCw, Search, Settings, Users, X,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { timeAgo } from '../lib/format.js';

const NAV = [
  { to: '/', label: 'Search', icon: Search, role: 'viewer', end: true },
  { to: '/calculator', label: 'Cost calculator', icon: Calculator, role: 'viewer' },
  { to: '/analytics', label: 'Analytics', icon: BarChart3, role: 'manager' },
];
const ADMIN_NAV = [
  { to: '/admin/sync', label: 'Sync status', icon: RefreshCw, role: 'manager' },
  { to: '/admin/users', label: 'Users & roles', icon: Users, role: 'admin', needsLogin: true },
  { to: '/admin/settings', label: 'Settings', icon: Settings, role: 'admin' },
];

export function useSummary() {
  return useQuery({ queryKey: ['summary'], queryFn: () => api('/summary'), refetchInterval: 60_000, staleTime: 30_000 });
}

function SyncPill() {
  const { data } = useSummary();
  const { can } = useAuth();
  const sync = data?.sync;
  if (!sync) return null;
  let tone = 'bg-emerald-500';
  let text = `Synced ${timeAgo(sync.lastSuccessAt)}`;
  if (!sync.configured) {
    tone = 'bg-slate-400';
    text = 'Sync not configured';
  } else if (sync.lastRun?.status === 'running') {
    tone = 'bg-sky-500 animate-pulse';
    text = 'Syncing…';
  } else if (sync.lastRun?.status === 'failed') {
    tone = 'bg-rose-500';
    text = 'Last sync failed';
  } else if (sync.lastRun?.status === 'partial' || sync.lastRun?.warningCount) {
    tone = 'bg-amber-500';
  }
  const content = (
    <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600 shadow-sm">
      <span className={clsx('h-2 w-2 rounded-full', tone)} />
      <span className="hidden sm:inline">{text}</span>
    </span>
  );
  return can('manager') ? <NavLink to="/admin/sync" title={text}>{content}</NavLink> : <span title={text}>{content}</span>;
}

function NavItems({ items, onNavigate }) {
  const { can, user } = useAuth();
  return items.filter((i) => can(i.role) && !(i.needsLogin && user?.guest)).map((item) => (
    <NavLink
      key={item.to}
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      className={({ isActive }) => clsx('group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
        isActive ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white')}
    >
      <item.icon className="h-[18px] w-[18px] shrink-0" />
      {item.label}
    </NavLink>
  ));
}

function Sidebar({ onNavigate }) {
  const { can } = useAuth();
  const { data } = useSummary();
  return (
    <div className="flex h-full flex-col bg-slate-900 px-3 py-4">
      <div className="mb-6 flex items-center gap-2.5 px-2">
        <img src="/favicon.svg" alt="" className="h-8 w-8" />
        <div className="leading-tight">
          <p className="text-sm font-semibold text-white">Cost Intelligence</p>
          <p className="text-[11px] text-slate-400">TopTrend24 cost list</p>
        </div>
      </div>
      <nav className="space-y-1">
        <NavItems items={NAV} onNavigate={onNavigate} />
      </nav>
      {can('manager') && (
        <>
          <p className="mb-2 mt-6 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Administration</p>
          <nav className="space-y-1">
            <NavItems items={ADMIN_NAV} onNavigate={onNavigate} />
          </nav>
        </>
      )}
      {data && (
        <div className="mt-auto rounded-lg bg-white/5 p-3 text-xs text-slate-400">
          <div className="flex justify-between"><span>Cargo items</span><span className="tabular font-medium text-sky-300">{data.counts.CARGO}</span></div>
          <div className="mt-1 flex justify-between"><span>Container items</span><span className="tabular font-medium text-amber-300">{data.counts.CONTAINER}</span></div>
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  if (!user || user.guest) return null;
  const initials = user.name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 rounded-lg p-1 pr-2 hover:bg-slate-100" aria-expanded={open}>
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white">{initials}</span>
        <span className="hidden text-left leading-tight md:block">
          <span className="block text-sm font-medium text-slate-900">{user.name}</span>
          <span className="block text-[11px] capitalize text-slate-500">{user.role}</span>
        </span>
        <ChevronDown className="hidden h-4 w-4 text-slate-400 md:block" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-40 mt-2 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-pop">
            <div className="border-b border-slate-100 px-3 py-2">
              <p className="truncate text-sm font-medium">{user.name}</p>
              <p className="truncate text-xs text-slate-500">{user.email}</p>
            </div>
            <NavLink to="/account" onClick={() => setOpen(false)} className="mt-1 flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-100">
              <KeyRound className="h-4 w-4" /> Change password
            </NavLink>
            <button type="button" onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-rose-600 hover:bg-rose-50">
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export function Layout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 lg:block">
        <Sidebar />
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw]">
            <Sidebar onNavigate={() => setMobileOpen(false)} />
            <button type="button" onClick={() => setMobileOpen(false)} className="absolute right-3 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-white/10" aria-label="Close menu">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}
      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/80 px-4 backdrop-blur sm:px-6">
          <button type="button" className="btn-ghost -ml-2 p-2 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex-1" />
          <SyncPill />
          <UserMenu />
        </header>
        <main key={location.pathname} className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
