import { lazy, Suspense, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowRight, Calculator, FileSpreadsheet, GitCompareArrows, History, TrendingDown, TrendingUp } from 'lucide-react';
import { api } from '../lib/api.js';

const HistoryChart = lazy(() => import('./HistoryChart.jsx'));
import { fmtDate, fmtDateTime, fmtNumber, fmtPct, pctChange, priceDisplay, PRICE_FIELDS, timeAgo } from '../lib/format.js';
import { Badge, CATEGORY_META, CategoryBadge, Drawer, ErrorBox, Segmented, Spinner } from './ui.jsx';

function ChangePill({ pct }) {
  if (pct === null || Math.abs(pct) < 0.005) return null;
  const up = pct > 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className={clsx('inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-semibold', up ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700')}>
      <Icon className="h-3 w-3" />{fmtPct(pct)}
    </span>
  );
}

function Comparison({ product, counterpart }) {
  const rows = PRICE_FIELDS.map((f) => ({ ...f, a: product[f.key], b: counterpart[f.key], at: product[`${f.key}Text`], bt: counterpart[`${f.key}Text`] }));
  return (
    <div className="rounded-xl border border-slate-200">
      <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
        <GitCompareArrows className="h-4 w-4 text-slate-400" />
        <h3 className="text-sm font-semibold text-slate-900">Cargo vs Container</h3>
        <span className="text-xs text-slate-400">separate records, compared side by side</span>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-slate-500">
            <th className="px-4 py-2 text-left font-medium" />
            <th className="px-4 py-2 text-right font-medium"><CategoryBadge category={product.category} /></th>
            <th className="px-4 py-2 text-right font-medium"><CategoryBadge category={counterpart.category} /></th>
            <th className="px-4 py-2 text-right font-medium">Difference</th>
          </tr>
        </thead>
        <tbody className="tabular divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="px-4 py-2 text-slate-500">{r.label}</td>
              <td className="px-4 py-2 text-right font-medium">{priceDisplay(r.a, r.at)}</td>
              <td className="px-4 py-2 text-right font-medium">{priceDisplay(r.b, r.bt)}</td>
              <td className="px-4 py-2 text-right">
                {typeof r.a === 'number' && typeof r.b === 'number' ? (
                  <span className={clsx('text-xs font-medium', r.b - r.a > 0 ? 'text-rose-600' : r.b - r.a < 0 ? 'text-emerald-600' : 'text-slate-400')}>
                    {r.b - r.a > 0 ? '+' : ''}{fmtNumber(r.b - r.a)} ({fmtPct(pctChange(r.a, r.b))})
                  </span>
                ) : '—'}
              </td>
            </tr>
          ))}
          <tr>
            <td className="px-4 py-2 text-slate-500">Updated</td>
            <td className="px-4 py-2 text-right text-xs">{fmtDate(product.dateUpdated)}</td>
            <td className="px-4 py-2 text-right text-xs">{fmtDate(counterpart.dateUpdated)}</td>
            <td />
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function ProductDrawer({ productId, onClose, onOpenOther }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['product', productId],
    queryFn: () => api(`/products/${productId}`),
    enabled: Boolean(productId),
  });
  const p = data?.product;
  const history = useMemo(() => data?.history || [], [data]);
  const meta = p ? CATEGORY_META[p.category] : null;

  const previous = useMemo(() => {
    // The history entry before the current one (for "change vs previous cost").
    if (history.length < 2) return null;
    return history[history.length - 2];
  }, [history]);

  const title = p ? (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <CategoryBadge category={p.category} size="md" />
        {p.isDeleted && <Badge tone="red">Removed from sheet</Badge>}
        {p.occurrences > 1 && <Badge tone="slate">{p.occurrences} rows in sheet</Badge>}
      </div>
      <h2 className="mt-2 text-lg font-semibold leading-snug text-slate-900">{p.name}</h2>
    </div>
  ) : <span className="text-sm text-slate-500">Loading…</span>;

  return (
    <Drawer open={Boolean(productId)} onClose={onClose} title={title} wide>
      {isLoading && <div className="flex justify-center py-16"><Spinner className="h-6 w-6 text-brand-600" /></div>}
      <ErrorBox error={error} className="m-5" />
      {p && (
        <div className="space-y-6 p-5">
          <div className="grid grid-cols-3 gap-3">
            {PRICE_FIELDS.map((f) => (
              <div key={f.key} className={clsx('rounded-xl border border-slate-200 p-3 sm:p-4', f.key === 'rate' && meta.soft)}>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{f.label}</p>
                <p className="tabular mt-1 text-lg font-semibold text-slate-900 sm:text-2xl">
                  {typeof p[f.key] === 'number' && f.prefix}{priceDisplay(p[f.key], p[`${f.key}Text`])}
                </p>
                {previous && <div className="mt-1"><ChangePill pct={pctChange(previous[f.key], p[f.key])} /></div>}
              </div>
            ))}
          </div>

          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
            <div><dt className="text-xs text-slate-500">Date updated</dt><dd className="font-medium">{p.dateUpdated ? fmtDate(p.dateUpdated) : p.dateText || '—'}</dd></div>
            <div><dt className="text-xs text-slate-500">Sheet tab / row</dt><dd className="flex items-center gap-1 font-medium"><FileSpreadsheet className="h-3.5 w-3.5 text-slate-400" />{p.category} · row {p.sheetRow ?? '—'}</dd></div>
            <div><dt className="text-xs text-slate-500">Last change detected</dt><dd className="font-medium" title={fmtDateTime(p.lastChangedAt)}>{timeAgo(p.lastChangedAt)}</dd></div>
            {p.sectionDate && <div><dt className="text-xs text-slate-500">Date section</dt><dd className="font-medium">{fmtDate(p.sectionDate)}</dd></div>}
            <div><dt className="text-xs text-slate-500">First seen</dt><dd className="font-medium">{fmtDateTime(p.firstSeenAt)}</dd></div>
            <div><dt className="text-xs text-slate-500">Price records</dt><dd className="font-medium">{history.length}</dd></div>
          </dl>

          <div className="flex flex-wrap gap-2">
            <Link to={`/calculator?product=${p.id}`} className="btn-secondary"><Calculator className="h-4 w-4" />Open in cost calculator</Link>
            {data.counterpart && (
              <button type="button" className="btn-ghost" onClick={() => onOpenOther(data.counterpart.id)}>
                View {data.counterpart.category.toLowerCase()} record <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>

          {data.counterpart && <Comparison product={p} counterpart={data.counterpart} />}

          <Suspense fallback={<div className="h-52" />}><HistoryChart history={history} color={meta.color} /></Suspense>

          <div>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900"><History className="h-4 w-4 text-slate-400" />Price history</h3>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Date</th>
                    <th className="px-3 py-2 text-right font-medium">Rate</th>
                    <th className="px-3 py-2 text-right font-medium">Dollar</th>
                    <th className="px-3 py-2 text-right font-medium">RMB</th>
                    <th className="px-3 py-2 text-right font-medium">Change</th>
                  </tr>
                </thead>
                <tbody className="tabular divide-y divide-slate-100">
                  {[...history].reverse().map((h, idx, arr) => {
                    const prev = arr[idx + 1];
                    const field = ['rate', 'dollar', 'rmb'].find((k) => typeof h[k] === 'number' && typeof prev?.[k] === 'number');
                    return (
                      <tr key={h.id} className={idx === 0 ? 'bg-slate-50/60' : ''}>
                        <td className="whitespace-nowrap px-3 py-2">
                          {h.dateUpdated ? fmtDate(h.dateUpdated) : <span className="text-slate-400">no date</span>}
                          {idx === 0 && <Badge tone="brand" className="ml-2">Current</Badge>}
                          <p className="text-[11px] text-slate-400">{h.source === 'sheet' ? `Sheet row ${h.sheetRow ?? '—'}` : 'Change detected'} · {fmtDateTime(h.observedAt)}</p>
                        </td>
                        <td className="px-3 py-2 text-right">{fmtNumber(h.rate)}</td>
                        <td className="px-3 py-2 text-right">{fmtNumber(h.dollar)}</td>
                        <td className="px-3 py-2 text-right">{fmtNumber(h.rmb)}</td>
                        <td className="px-3 py-2 text-right">{field ? <ChangePill pct={pctChange(prev[field], h[field])} /> : <span className="text-slate-300">—</span>}</td>
                      </tr>
                    );
                  })}
                  {history.length === 0 && (
                    <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-400">No history yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {data.changes.length > 0 && (
            <div>
              <h3 className="mb-3 text-sm font-semibold text-slate-900">Detected changes</h3>
              <ol className="space-y-2">
                {data.changes.map((c) => (
                  <li key={c.id} className="flex items-start gap-3 rounded-lg border border-slate-100 px-3 py-2 text-sm">
                    <Badge tone={{ added: 'green', modified: 'blue', deleted: 'red', restored: 'amber' }[c.type]}>{c.type}</Badge>
                    <div className="min-w-0 flex-1 text-slate-600">
                      {c.type === 'modified' && PRICE_FIELDS.filter((f) => c.before?.[f.key] !== c.after?.[f.key]).map((f) => (
                        <span key={f.key} className="tabular mr-3 inline-block">{f.label}: {fmtNumber(c.before?.[f.key])} → <b className="text-slate-900">{fmtNumber(c.after?.[f.key])}</b></span>
                      ))}
                      {c.type === 'modified' && c.before?.dateUpdated !== c.after?.dateUpdated && (
                        <span className="mr-3 inline-block">Date: {fmtDate(c.before?.dateUpdated)} → {fmtDate(c.after?.dateUpdated)}</span>
                      )}
                      {c.type === 'modified' && c.before?.name !== c.after?.name && <span className="mr-3 inline-block">Name spelling changed</span>}
                    </div>
                    <span className="shrink-0 text-xs text-slate-400" title={fmtDateTime(c.at)}>{timeAgo(c.at)}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
