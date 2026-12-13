import clsx from 'clsx';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, History, Layers, PackageSearch } from 'lucide-react';
import { daysSince, fmtDate, fmtInt, priceDisplay } from '../lib/format.js';
import { Badge, CATEGORY_META, CategoryBadge, EmptyState, Spinner } from './ui.jsx';

const ALL_META = { label: 'All', icon: Layers, accent: 'border-t-brand-500', soft: 'bg-brand-50', text: 'text-brand-700' };

const COLUMNS = [
  { key: 'name', label: 'Item name', align: 'left' },
  { key: 'rate', label: 'Rate', align: 'right' },
  { key: 'dollar', label: 'Dollar', align: 'right' },
  { key: 'rmb', label: 'RMB', align: 'right' },
  { key: 'date', label: 'Date updated', align: 'right' },
];

function SortHeader({ col, sort, dir, onSort }) {
  const activeSort = sort === col.key;
  const Icon = !activeSort ? ChevronsUpDown : dir === 'desc' ? ArrowDown : ArrowUp;
  return (
    <th scope="col" className={clsx('px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500', col.align === 'right' ? 'text-right' : 'text-left')}>
      <button
        type="button"
        onClick={() => onSort(col.key)}
        className={clsx('inline-flex items-center gap-1 rounded hover:text-slate-900', activeSort && 'text-slate-900', col.align === 'right' && 'flex-row-reverse')}
      >
        {col.label}
        <Icon className={clsx('h-3.5 w-3.5', !activeSort && 'opacity-40')} />
      </button>
    </th>
  );
}

function Freshness({ date }) {
  const d = daysSince(date);
  if (d === null) return null;
  if (d <= 30) return <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" title="Updated in the last 30 days" />;
  if (d > 180) return <span className="h-1.5 w-1.5 rounded-full bg-slate-300" title="Not updated for over 6 months" />;
  return null;
}

/** One clearly-labelled results panel for a single category. */
export function ProductTable({ category, result, loading, sort, dir, onSort, onOpen, onPage, query }) {
  const meta = CATEGORY_META[category] || ALL_META;
  const mixed = category === 'ALL'; // Cargo + Container listed together: label every row
  const Icon = meta.icon;
  const items = result?.items || [];
  const total = result?.total || 0;
  const page = result?.page || 1;
  const pageSize = result?.pageSize || 25;
  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <section className={clsx('card overflow-hidden border-t-4', meta.accent)} aria-label={`${meta.label} results`}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className={clsx('flex h-8 w-8 items-center justify-center rounded-lg', meta.soft, meta.text)}>
            <Icon className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-900">{mixed ? 'All items · Cargo + Container' : category}</h2>
            <p className="text-xs text-slate-500">
              {loading && !result ? 'Loading…' : `${fmtInt(total)} item${total === 1 ? '' : 's'}`}
              {result?.fuzzy && <span className="ml-1 text-amber-700">· showing close matches</span>}
            </p>
          </div>
        </div>
        {loading && result && <Spinner className="text-slate-400" />}
      </header>

      {!loading && items.length === 0 ? (
        <EmptyState icon={PackageSearch} title={mixed ? 'No items found' : `No ${meta.label.toLowerCase()} items found`}>
          {query ? 'Try a shorter search or fewer filters.' : 'Nothing matches the current filters.'}
        </EmptyState>
      ) : (
        <>
          {/* Desktop / tablet table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="min-w-full divide-y divide-slate-100">
              <thead className="bg-slate-50/70">
                <tr>
                  {COLUMNS.map((c) => <SortHeader key={c.key} col={c} sort={sort} dir={dir} onSort={onSort} />)}
                </tr>
              </thead>
              <tbody className={clsx('divide-y divide-slate-100 bg-white', loading && 'opacity-60')}>
                {items.map((p) => (
                  <tr key={p.id} onClick={() => onOpen(p)} className="cursor-pointer transition hover:bg-slate-50">
                    <td className="max-w-md px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Freshness date={p.dateUpdated} />
                        {mixed && <CategoryBadge category={p.category} />}
                        <span className="truncate text-sm font-medium text-slate-900">{p.name}</span>
                        {p.historyCount > 1 && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-slate-400" title={`${p.historyCount} price records`}>
                            <History className="h-3 w-3" />{p.historyCount}
                          </span>
                        )}
                        {p.isDeleted && <Badge tone="red">Deleted</Badge>}
                      </div>
                    </td>
                    <td className="tabular whitespace-nowrap px-4 py-3 text-right text-sm font-semibold text-slate-900">{priceDisplay(p.rate, p.rateText)}</td>
                    <td className="tabular whitespace-nowrap px-4 py-3 text-right text-sm text-slate-700">{p.dollar !== null ? '$' : ''}{priceDisplay(p.dollar, p.dollarText)}</td>
                    <td className="tabular whitespace-nowrap px-4 py-3 text-right text-sm text-slate-700">{p.rmb !== null ? '¥' : ''}{priceDisplay(p.rmb, p.rmbText)}</td>
                    <td className="tabular whitespace-nowrap px-4 py-3 text-right text-sm text-slate-500">{p.dateUpdated ? fmtDate(p.dateUpdated) : p.dateText || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <ul className={clsx('divide-y divide-slate-100 md:hidden', loading && 'opacity-60')}>
            {items.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => onOpen(p)} className="w-full px-4 py-3 text-left active:bg-slate-50">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-medium text-slate-900">{mixed && <span className="mr-2 align-middle"><CategoryBadge category={p.category} /></span>}{p.name}</p>
                    {p.isDeleted && <Badge tone="red">Deleted</Badge>}
                  </div>
                  <div className="tabular mt-2 grid grid-cols-3 gap-2 text-xs">
                    <div><p className="text-slate-400">Rate</p><p className="font-semibold text-slate-900">{priceDisplay(p.rate, p.rateText)}</p></div>
                    <div><p className="text-slate-400">Dollar</p><p className="text-slate-700">{priceDisplay(p.dollar, p.dollarText)}</p></div>
                    <div><p className="text-slate-400">RMB</p><p className="text-slate-700">{priceDisplay(p.rmb, p.rmbText)}</p></div>
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-400">Updated {p.dateUpdated ? fmtDate(p.dateUpdated) : p.dateText || '—'}</p>
                </button>
              </li>
            ))}
          </ul>

          {pages > 1 && (
            <footer className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">
              <span className="tabular">
                {fmtInt((page - 1) * pageSize + 1)}–{fmtInt(Math.min(page * pageSize, total))} of {fmtInt(total)}
              </span>
              <div className="flex items-center gap-1">
                <button type="button" className="btn-secondary px-2 py-1" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="tabular px-2">{page} / {pages}</span>
                <button type="button" className="btn-secondary px-2 py-1" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </footer>
          )}
        </>
      )}
    </section>
  );
}
