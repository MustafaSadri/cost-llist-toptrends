import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { toast } from 'sonner';
import { ArrowRight, History, Minus, Plus, RefreshCw, RotateCcw, Search, TrendingDown, TrendingUp } from 'lucide-react';
import { api, toQuery } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtDate, fmtDateTime, fmtNumber, fmtPct, pctChange, PRICE_FIELDS, timeAgo } from '../lib/format.js';
import { CATEGORY_META, CategoryBadge, EmptyState, ErrorBox, PageHeader, Segmented, Spinner } from '../components/ui.jsx';
import { ProductDrawer } from '../components/ProductDrawer.jsx';
import { useSummary } from '../components/Layout.jsx';

const TYPES = {
  added: { label: 'New item', icon: Plus, cls: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' },
  modified: { label: 'Changed', icon: RefreshCw, cls: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20' },
  deleted: { label: 'Removed', icon: Minus, cls: 'bg-rose-50 text-rose-700 ring-rose-600/20' },
  restored: { label: 'Back again', icon: RotateCcw, cls: 'bg-amber-50 text-amber-800 ring-amber-600/20' },
};

function dayLabel(ts) {
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  const same = (a, b) => a.toDateString() === b.toDateString();
  if (same(d, today)) return 'Today';
  if (same(d, yesterday)) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function price(v) {
  return typeof v === 'number' ? fmtNumber(v) : '—';
}

/** "Rate 400 → 420 (+5.0%)" lines for a modified row. */
function ChangeDetails({ c }) {
  const b = c.before || {};
  const a = c.after || {};
  if (c.type === 'added' || c.type === 'restored') {
    return (
      <p className="tabular text-sm text-slate-600">
        {PRICE_FIELDS.map((f) => `${f.label} ${price(a[f.key])}`).join(' · ')}
        {a.dateUpdated && <> · Date {fmtDate(a.dateUpdated)}</>}
      </p>
    );
  }
  if (c.type === 'deleted') {
    return (
      <p className="tabular text-sm text-slate-500">
        Row removed from the sheet. Last values: {PRICE_FIELDS.map((f) => `${f.label} ${price(b[f.key])}`).join(' · ')}
      </p>
    );
  }
  const lines = [];
  for (const f of PRICE_FIELDS) {
    if (b[f.key] === a[f.key]) continue;
    const pct = pctChange(b[f.key], a[f.key]);
    lines.push(
      <span key={f.key} className="tabular inline-flex items-center gap-1.5">
        <span className="text-slate-500">{f.label}</span>
        <span className="text-slate-400 line-through">{price(b[f.key])}</span>
        <ArrowRight className="h-3 w-3 text-slate-400" />
        <span className="font-semibold text-slate-900">{price(a[f.key])}</span>
        {pct !== null && (
          <span className={clsx('inline-flex items-center gap-0.5 rounded px-1 text-[11px] font-semibold', pct > 0 ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700')}>
            {pct > 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}{fmtPct(pct)}
          </span>
        )}
      </span>,
    );
  }
  if (b.dateUpdated !== a.dateUpdated) {
    lines.push(
      <span key="date" className="inline-flex items-center gap-1.5">
        <span className="text-slate-500">Date</span>
        <span className="text-slate-400 line-through">{fmtDate(b.dateUpdated)}</span>
        <ArrowRight className="h-3 w-3 text-slate-400" />
        <span className="font-semibold text-slate-900">{fmtDate(a.dateUpdated)}</span>
      </span>,
    );
  }
  if (b.name !== a.name) {
    lines.push(<span key="name" className="text-slate-500">Name spelling: “{b.name}” → “{a.name}”</span>);
  }
  if (!lines.length) lines.push(<span key="text" className="text-slate-500">Cell text changed</span>);
  return <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">{lines}</div>;
}

export default function ChangesPage() {
  const [params, setParams] = useSearchParams();
  const { can } = useAuth();
  const qc = useQueryClient();
  const summary = useSummary();
  const [text, setText] = useState(params.get('q') || '');

  const category = params.get('category') || 'ALL';
  const type = params.get('type') || 'all';
  const q = params.get('q') || '';
  const productId = params.get('product');
  const set = (changes) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(changes)) (v ? next.set(k, v) : next.delete(k));
    return next;
  }, { replace: true });

  const changes = useInfiniteQuery({
    queryKey: ['changes', category, type, q],
    queryFn: ({ pageParam, signal }) => api(`/changes${toQuery({ category, type, q, page: pageParam, pageSize: 50 })}`, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
    refetchInterval: 60_000,
  });

  const syncNow = useMutation({
    mutationFn: () => api('/admin/sync', { method: 'POST' }),
    onSuccess: (r) => {
      const n = ['CARGO', 'CONTAINER'].reduce((s, c) => s + (r.stats?.[c]?.added || 0) + (r.stats?.[c]?.modified || 0) + (r.stats?.[c]?.deleted || 0) + (r.stats?.[c]?.restored || 0), 0);
      if (r.status === 'success') toast.success(n ? `Sync finished: ${n} change(s) found` : 'Sync finished: no new changes');
      else toast.warning('Sync finished with a problem. Open the sync details to see why.');
      ['changes', 'summary', 'products', 'product', 'sync'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    },
    onError: (e) => toast.error(e.message),
  });

  const items = useMemo(() => changes.data?.pages.flatMap((p) => p.items) || [], [changes.data]);
  const first = changes.data?.pages[0];
  const groups = useMemo(() => {
    const out = [];
    for (const c of items) {
      const label = dayLabel(c.at);
      if (!out.length || out[out.length - 1].label !== label) out.push({ label, items: [] });
      out[out.length - 1].items.push(c);
    }
    return out;
  }, [items]);

  const sync = summary.data?.sync;

  return (
    <>
      <PageHeader
        title="Recent changes"
        description="Everything that changed in the Google Sheet, newest first: new items, price and date changes, and removed rows."
        actions={can('admin') && sync?.configured && (
          <button type="button" className="btn-primary" onClick={() => syncNow.mutate()} disabled={syncNow.isPending}>
            <RefreshCw className={clsx('h-4 w-4', syncNow.isPending && 'animate-spin')} /> {syncNow.isPending ? 'Checking sheet…' : 'Check sheet now'}
          </button>
        )}
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Last 24 hours</p>
          <p className="tabular mt-1 text-2xl font-semibold">{first ? first.counts.day : '—'}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Last 7 days</p>
          <p className="tabular mt-1 text-2xl font-semibold">{first ? first.counts.week : '—'}</p>
        </div>
        <Link to="/admin/sync" className="card p-4 transition hover:border-slate-300">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Sheet last checked</p>
          <p className="mt-1 text-sm font-semibold text-slate-900">{sync?.lastSuccessAt ? timeAgo(sync.lastSuccessAt) : '—'}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {sync?.enabled ? `Automatically every ${sync.intervalMinutes} min` : 'Automatic check is off'} · details →
          </p>
        </Link>
      </div>

      <div className="card mb-6 flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
        <form className="relative flex-1" onSubmit={(e) => { e.preventDefault(); set({ q: text.trim() }); }}>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input h-10 pl-9" type="search" placeholder="Find changes for an item… (press Enter)" value={text}
            onChange={(e) => { setText(e.target.value); if (!e.target.value) set({ q: '' }); }} />
        </form>
        <Segmented
          value={category}
          onChange={(v) => set({ category: v === 'ALL' ? '' : v })}
          options={[
            { value: 'ALL', label: 'All' },
            { value: 'CARGO', label: 'Cargo', icon: CATEGORY_META.CARGO.icon },
            { value: 'CONTAINER', label: 'Container', icon: CATEGORY_META.CONTAINER.icon },
          ]}
        />
        <select className="input h-10 lg:w-44" value={type} onChange={(e) => set({ type: e.target.value === 'all' ? '' : e.target.value })} aria-label="Type of change">
          <option value="all">All changes</option>
          <option value="modified">Price / date changed</option>
          <option value="added">New items</option>
          <option value="deleted">Removed items</option>
          <option value="restored">Came back</option>
        </select>
      </div>

      <ErrorBox error={changes.error} className="mb-4" />

      {changes.isLoading ? (
        <div className="flex justify-center py-16"><Spinner className="h-6 w-6 text-brand-600" /></div>
      ) : items.length === 0 ? (
        <div className="card">
          <EmptyState icon={History} title={q || type !== 'all' || category !== 'ALL' ? 'No changes match these filters' : 'No changes recorded yet'}>
            {q || type !== 'all' || category !== 'ALL'
              ? 'Try clearing the search or filters.'
              : 'The app records every edit made in the Google Sheet from now on. Change a price in the sheet and it will appear here within 3 minutes.'}
          </EmptyState>
        </div>
      ) : (
        <div className="space-y-6">
          <p className="text-xs text-slate-500">{first.total.toLocaleString()} change{first.total === 1 ? '' : 's'} found</p>
          {groups.map((g) => (
            <section key={g.label}>
              <h2 className="sticky top-14 z-10 -mx-1 mb-2 bg-slate-50/95 px-1 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 backdrop-blur">{g.label}</h2>
              <ol className="card divide-y divide-slate-100 overflow-hidden">
                {g.items.map((c) => {
                  const t = TYPES[c.type];
                  return (
                    <li key={c.id}>
                      <button type="button" onClick={() => set({ product: String(c.productId) })}
                        className="flex w-full flex-col gap-2 px-4 py-3 text-left transition hover:bg-slate-50 sm:flex-row sm:items-start sm:gap-4">
                        <div className="flex shrink-0 items-center gap-2 sm:w-44 sm:flex-col sm:items-start sm:gap-1.5">
                          <span className="tabular text-sm font-medium text-slate-900" title={fmtDateTime(c.at)}>
                            {new Date(c.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                          </span>
                          <span className={clsx('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset', t.cls)}>
                            <t.icon className="h-3 w-3" />{t.label}
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <CategoryBadge category={c.category} />
                            <span className="font-medium text-slate-900">{c.after?.name || c.name}</span>
                            {(c.after?.sheetRow || c.before?.sheetRow) && (
                              <span className="text-xs text-slate-400">row {c.after?.sheetRow || c.before?.sheetRow}</span>
                            )}
                          </div>
                          <div className="mt-1"><ChangeDetails c={c} /></div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
          {changes.hasNextPage && (
            <div className="flex justify-center">
              <button type="button" className="btn-secondary" onClick={() => changes.fetchNextPage()} disabled={changes.isFetchingNextPage}>
                {changes.isFetchingNextPage ? <Spinner /> : null} Show older changes
              </button>
            </div>
          )}
        </div>
      )}

      <ProductDrawer
        productId={productId}
        onClose={() => set({ product: '' })}
        onOpenOther={(id) => set({ product: String(id) })}
      />
    </>
  );
}
