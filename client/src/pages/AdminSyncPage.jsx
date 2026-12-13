import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, ChevronDown, Copy, PlugZap, RefreshCw, XCircle } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtDateTime, fmtDuration, fmtInt, timeAgo } from '../lib/format.js';
import { Badge, CategoryBadge, ErrorBox, FullPageSpinner, PageHeader, Spinner } from '../components/ui.jsx';

const STATUS = {
  success: { tone: 'green', icon: CheckCircle2, label: 'Success' },
  partial: { tone: 'amber', icon: AlertTriangle, label: 'Partial' },
  failed: { tone: 'red', icon: XCircle, label: 'Failed' },
  running: { tone: 'blue', icon: RefreshCw, label: 'Running' },
};

function StatusBadge({ status }) {
  const s = STATUS[status] || STATUS.failed;
  return <Badge tone={s.tone}><s.icon className={clsx('h-3.5 w-3.5', status === 'running' && 'animate-spin')} />{s.label}</Badge>;
}

function CategoryStats({ category, s }) {
  if (!s) return null;
  if (s.error) {
    return (
      <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm">
        <CategoryBadge category={category} />
        <p className="mt-2 text-rose-800">{s.error}</p>
      </div>
    );
  }
  const items = [
    ['Rows read', s.validRows], ['Added', s.added], ['Modified', s.modified], ['Removed', s.deleted],
    ['Restored', s.restored], ['Unchanged', s.unchanged], ['History entries', s.historyAdded],
    ['Blank rows skipped', s.blankRows], ['Date separators', s.separatorRows], ['Heading rows skipped', s.labelRows],
    ['Duplicate-name rows', s.duplicateRows],
  ];
  return (
    <div className="rounded-lg border border-slate-200 p-3">
      <div className="flex items-center justify-between"><CategoryBadge category={category} /><span className="text-xs text-slate-400">{fmtDuration(s.ms)}</span></div>
      <dl className="tabular mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
        {items.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2"><dt className="text-slate-500">{k}</dt><dd className="font-medium text-slate-900">{fmtInt(v ?? 0)}</dd></div>
        ))}
      </dl>
    </div>
  );
}

function RunRow({ run, defaultOpen }) {
  const [open, setOpen] = useState(defaultOpen);
  const total = (k) => ['CARGO', 'CONTAINER'].reduce((sum, c) => sum + (run.stats?.[c]?.[k] || 0), 0);
  return (
    <li className="border-b border-slate-100 last:border-0">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full flex-wrap items-center gap-3 px-5 py-3 text-left text-sm hover:bg-slate-50" aria-expanded={open}>
        <StatusBadge status={run.status} />
        <span className="font-medium text-slate-900">#{run.id}</span>
        <span className="text-slate-500" title={fmtDateTime(run.startedAt)}>{timeAgo(run.startedAt)}</span>
        <span className="text-xs capitalize text-slate-400">{run.trigger}{run.triggeredBy ? ` by ${run.triggeredBy}` : ''}</span>
        <span className="tabular ml-auto text-xs text-slate-500">
          +{total('added')} ~{total('modified')} −{total('deleted')} · {fmtDuration(run.durationMs)}
        </span>
        {run.warnings?.length > 0 && <Badge tone="amber">{run.warnings.length} warning{run.warnings.length > 1 ? 's' : ''}</Badge>}
        <ChevronDown className={clsx('h-4 w-4 text-slate-400 transition', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="space-y-3 bg-slate-50/60 px-5 pb-4 pt-1">
          {run.error && <pre className="whitespace-pre-wrap rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{run.error}</pre>}
          {run.warnings?.map((w, i) => (
            <div key={i} className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><AlertTriangle className="h-4 w-4 shrink-0" />{w}</div>
          ))}
          <div className="grid gap-3 lg:grid-cols-2">
            <CategoryStats category="CARGO" s={run.stats?.CARGO} />
            <CategoryStats category="CONTAINER" s={run.stats?.CONTAINER} />
          </div>
        </div>
      )}
    </li>
  );
}

export default function AdminSyncPage() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ['sync'], queryFn: () => api('/admin/sync'), refetchInterval: 10_000 });
  const [check, setCheck] = useState(null);

  const refreshAll = () => ['sync', 'summary', 'products', 'analytics', 'product'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

  const syncNow = useMutation({
    mutationFn: () => api('/admin/sync', { method: 'POST' }),
    onSuccess: (r) => {
      if (r.status === 'success') toast.success(`Sync finished in ${fmtDuration(r.durationMs)}`);
      else if (r.status === 'partial') toast.warning('Sync finished with errors in one tab. See details below.');
      else toast.error('Sync failed. See details below.');
      refreshAll();
    },
    onError: (e) => { toast.error(e.message); refreshAll(); },
  });
  const testConn = useMutation({
    mutationFn: () => api('/admin/sync/check', { method: 'POST' }),
    onSuccess: (r) => setCheck({ ok: true, ...r }),
    onError: (e) => setCheck({ ok: false, error: e.message }),
  });
  const forceDelete = useMutation({
    mutationFn: (category) => api('/admin/sync/force-deletions', { method: 'POST', body: { category } }),
    onSuccess: (r) => { toast.success(`${r.deleted} item(s) marked as removed`); refreshAll(); },
    onError: (e) => toast.error(e.message),
  });

  if (isLoading) return <FullPageSpinner />;
  if (error) return <ErrorBox error={error} />;

  const latest = data.runs[0];
  const lastOk = data.runs.find((r) => r.status === 'success' || r.status === 'partial');
  const held = latest && ['CARGO', 'CONTAINER'].filter((c) => latest.stats?.[c]?.deletionsSkipped > 0);

  return (
    <>
      <PageHeader
        title="Google Sheets synchronisation"
        description="The app reads the CARGO and CONTAINER tabs automatically. Your Google Sheet is never changed."
        actions={can('admin') && (
          <>
            <button type="button" className="btn-secondary" onClick={() => testConn.mutate()} disabled={testConn.isPending || !data.configured}>
              {testConn.isPending ? <Spinner /> : <PlugZap className="h-4 w-4" />} Test connection
            </button>
            <button type="button" className="btn-primary" onClick={() => syncNow.mutate()} disabled={syncNow.isPending || !data.configured}>
              <RefreshCw className={clsx('h-4 w-4', syncNow.isPending && 'animate-spin')} /> {syncNow.isPending ? 'Syncing…' : 'Sync now'}
            </button>
          </>
        )}
      />

      {!data.configured && (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">Google Sheets is not connected yet.</p>
          <p className="mt-1">Set <code>GOOGLE_SHEET_ID</code> and <code>GOOGLE_SERVICE_ACCOUNT_JSON</code> in the environment variables, then restart. See the setup guide, section 2.</p>
        </div>
      )}

      {check && (
        <div className={clsx('mb-6 rounded-xl border p-4 text-sm', check.ok && !check.missingTabs?.length ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-rose-200 bg-rose-50 text-rose-900')}>
          {check.ok ? (
            <>
              <p className="font-semibold">Connected to “{check.title}”.</p>
              <p className="mt-1">Tabs found: {check.tabs.join(', ')}</p>
              {check.missingTabs?.length > 0 && <p className="mt-1 font-semibold">Missing tab(s): {check.missingTabs.join(', ')}. Check the tab names.</p>}
            </>
          ) : <p>{check.error}</p>}
        </div>
      )}

      {held?.length > 0 && can('admin') && (
        <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4" />Removals were held back for safety</p>
          <p className="mt-1">Many items disappeared from a tab at once. If someone cleared the tab by mistake, restore it in Google Sheets and nothing will be lost. If the removal is intended, confirm it:</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {held.map((c) => (
              <button key={c} type="button" className="btn-danger" disabled={forceDelete.isPending}
                onClick={() => { if (window.confirm(`Mark all ${c} items that are no longer in the sheet as removed? Their history is kept.`)) forceDelete.mutate(c); }}>
                Confirm removals in {c}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Latest sync</p>
          <div className="mt-2 flex items-center gap-2">{latest ? <StatusBadge status={latest.status} /> : <span className="text-sm text-slate-500">Never run</span>}</div>
          {latest && <p className="mt-1 text-xs text-slate-500">{fmtDateTime(latest.startedAt)}</p>}
        </div>
        <div className="card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Last successful sync</p>
          <p className="mt-2 text-sm font-semibold text-slate-900">{lastOk ? timeAgo(lastOk.finishedAt) : '—'}</p>
          {lastOk && <p className="mt-1 text-xs text-slate-500">{fmtDateTime(lastOk.finishedAt)}</p>}
        </div>
        <div className="card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Automatic schedule</p>
          <p className="mt-2 text-sm font-semibold text-slate-900">{data.scheduler.enabled ? `Every ${data.scheduler.intervalMinutes} min` : 'Off'}</p>
          {data.scheduler.nextRunAt && <p className="mt-1 text-xs text-slate-500">Next: {fmtDateTime(data.scheduler.nextRunAt)}</p>}
        </div>
        <div className="card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Source</p>
          <p className="mt-2 truncate text-sm font-semibold text-slate-900">Sheet {data.spreadsheetId || '—'}</p>
          <p className="mt-1 text-xs text-slate-500">Tabs: {data.tabs.CARGO}, {data.tabs.CONTAINER} · dates {data.dateOrder === 'DMY' ? 'day.month.year' : 'month.day.year'}</p>
        </div>
      </div>

      {data.serviceAccountEmail && (
        <div className="card mt-4 flex flex-wrap items-center gap-3 p-4 text-sm">
          <span className="text-slate-500">Service account (share the sheet with this email as <b>Viewer</b>):</span>
          <code className="rounded bg-slate-100 px-2 py-1 text-xs">{data.serviceAccountEmail}</code>
          <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => { navigator.clipboard?.writeText(data.serviceAccountEmail); toast.success('Copied'); }}>
            <Copy className="h-3.5 w-3.5" /> Copy
          </button>
        </div>
      )}

      <section className="card mt-6 overflow-hidden">
        <header className="border-b border-slate-100 px-5 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Sync history</h2>
          <p className="text-xs text-slate-500">Last 30 runs. Click a run to see what changed, warnings and errors.</p>
        </header>
        {data.runs.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-500">No syncs yet.</p>
        ) : (
          <ul>{data.runs.map((r, i) => <RunRow key={r.id} run={r} defaultOpen={i === 0} />)}</ul>
        )}
      </section>
    </>
  );
}
