import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { toast } from 'sonner';
import { Download, Layers, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { api, download, toQuery } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { SearchBox } from '../components/SearchBox.jsx';
import { ProductTable } from '../components/ProductTable.jsx';
import { ProductDrawer } from '../components/ProductDrawer.jsx';
import { CATEGORY_META, ErrorBox, PageHeader, Segmented, Spinner } from '../components/ui.jsx';
import { useSummary } from '../components/Layout.jsx';

const FILTER_KEYS = ['rateMin', 'rateMax', 'dollarMin', 'dollarMax', 'rmbMin', 'rmbMax', 'dateFrom', 'dateTo', 'changedDays', 'missingPrice', 'status'];
const SORTS = [
  { value: 'date', label: 'Date updated' },
  { value: 'name', label: 'Name' },
  { value: 'rate', label: 'Rate' },
  { value: 'dollar', label: 'Dollar' },
  { value: 'rmb', label: 'RMB' },
  { value: 'relevance', label: 'Best match' },
];
const DEFAULT_DIR = { name: 'asc', rate: 'asc', dollar: 'asc', rmb: 'asc', date: 'desc', changed: 'desc', relevance: 'asc' };
const PAGE_SIZE = 25;
const PAGE_PARAM = { ALL: 'page', CARGO: 'cargoPage', CONTAINER: 'containerPage' };


function RangeInputs({ label, minKey, maxKey, values, set, step = 'any' }) {
  return (
    <div>
      <label className="label">{label}</label>
      <div className="flex items-center gap-2">
        <input className="input" type="number" inputMode="decimal" step={step} placeholder="Min" value={values[minKey] || ''} onChange={(e) => set(minKey, e.target.value)} aria-label={`${label} minimum`} />
        <span className="text-slate-400">–</span>
        <input className="input" type="number" inputMode="decimal" step={step} placeholder="Max" value={values[maxKey] || ''} onChange={(e) => set(maxKey, e.target.value)} aria-label={`${label} maximum`} />
      </div>
    </div>
  );
}

export default function SearchPage() {
  const [params, setParams] = useSearchParams();
  const { can } = useAuth();
  const summary = useSummary();
  const [showFilters, setShowFilters] = useState(() => FILTER_KEYS.some((k) => params.get(k)));
  const [exporting, setExporting] = useState(false);

  const q = params.get('q') || '';
  const category = params.get('category') || 'ALL';
  const sort = params.get('sort') || 'date'; // newest DATE UPDATED first, always by default
  const dir = params.get('dir') || DEFAULT_DIR[sort];
  const productId = params.get('product');
  const filters = Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) || '']));
  const activeFilterCount = FILTER_KEYS.filter((k) => filters[k] && !(k === 'status' && filters[k] === 'active') && !(k === 'missingPrice' && filters[k] === 'any')).length;

  const update = useCallback((changes, { resetPages = true } = {}) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [k, v] of Object.entries(changes)) {
        if (v === '' || v === null || v === undefined) next.delete(k);
        else next.set(k, v);
      }
      if (resetPages) Object.values(PAGE_PARAM).forEach((k) => next.delete(k));
      return next;
    }, { replace: true });
  }, [setParams]);

  const baseQuery = useMemo(() => ({ q, sort, dir, ...filters, pageSize: PAGE_SIZE }), [q, sort, dir, JSON.stringify(filters)]); // eslint-disable-line react-hooks/exhaustive-deps
  const categories = [category]; // 'ALL' = one combined newest-first list

  const useCategoryResults = (cat) => {
    const page = Number(params.get(PAGE_PARAM[cat]) || 1);
    return useQuery({
      queryKey: ['products', cat, baseQuery, page],
      queryFn: ({ signal }) => api(`/products${toQuery({ ...baseQuery, category: cat, page })}`, { signal }),
      enabled: categories.includes(cat),
      placeholderData: keepPreviousData,
      staleTime: 20_000,
    });
  };
  const all = useCategoryResults('ALL');
  const cargo = useCategoryResults('CARGO');
  const container = useCategoryResults('CONTAINER');
  const results = { ALL: all, CARGO: cargo, CONTAINER: container };

  const onSort = (key) => {
    if (key === sort) update({ dir: dir === DEFAULT_DIR[key] ? (dir === 'asc' ? 'desc' : 'asc') : '' });
    else update({ sort: key === 'date' ? '' : key, dir: '' });
  };

  const doExport = async () => {
    setExporting(true);
    try {
      await download(`/export${toQuery({ ...baseQuery, category })}`, 'cost-list.xlsx');
      toast.success('Excel file downloaded');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setExporting(false);
    }
  };

  const counts = summary.data?.counts;
  const totalFor = (cat) => results[cat].data?.groups?.[cat]?.total;

  return (
    <>
      <PageHeader
        title="Product cost search"
        description="Search the live cost list. Cargo and Container are always kept separate."
        actions={can('manager') && (
          <button type="button" className="btn-secondary" onClick={doExport} disabled={exporting}>
            {exporting ? <Spinner /> : <Download className="h-4 w-4" />} Export to Excel
          </button>
        )}
      />

      <div className="card mb-6 space-y-4 p-4 sm:p-5">
        <SearchBox
          value={q}
          category={category}
          autoFocus
          onSubmit={(text) => update({ q: text })}
          onPick={(s) => update({ product: String(s.id) }, { resetPages: false })}
        />
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <Segmented
            value={category}
            onChange={(v) => update({ category: v === 'ALL' ? '' : v })}
            className="w-full overflow-x-auto sm:w-auto"
            options={[
              { value: 'ALL', label: 'All', icon: Layers, count: q || activeFilterCount ? totalFor('ALL') : counts ? counts.CARGO + counts.CONTAINER : undefined },
              { value: 'CARGO', label: 'Cargo', icon: CATEGORY_META.CARGO.icon, count: q || activeFilterCount ? totalFor('CARGO') : counts?.CARGO },
              { value: 'CONTAINER', label: 'Container', icon: CATEGORY_META.CONTAINER.icon, count: q || activeFilterCount ? totalFor('CONTAINER') : counts?.CONTAINER },
            ]}
          />
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="sort">Sort by</label>
            <select id="sort" className="input h-9 w-auto py-1.5" value={sort} onChange={(e) => update({ sort: e.target.value === 'date' ? '' : e.target.value, dir: '' })}>
              {SORTS.filter((s) => s.value !== 'relevance' || q).map((s) => <option key={s.value} value={s.value}>Sort: {s.label}</option>)}
            </select>
            {sort !== 'relevance' && (
              <button type="button" className="btn-secondary h-9" onClick={() => update({ dir: dir === 'asc' ? 'desc' : 'asc' })} aria-label="Toggle sort direction">
                {sort === 'date' ? (dir === 'desc' ? 'Newest first ↓' : 'Oldest first ↑') : dir === 'asc' ? 'Ascending ↑' : 'Descending ↓'}
              </button>
            )}
            <button type="button" className={clsx('btn-secondary h-9', showFilters && 'border-brand-300 bg-brand-50 text-brand-700')} onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}>
              <SlidersHorizontal className="h-4 w-4" /> Filters
              {activeFilterCount > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-[11px] text-white">{activeFilterCount}</span>}
            </button>
          </div>
        </div>

        {showFilters && (
          <div className="grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <RangeInputs label="Rate" minKey="rateMin" maxKey="rateMax" values={filters} set={(k, v) => update({ [k]: v })} />
            <RangeInputs label="Dollar" minKey="dollarMin" maxKey="dollarMax" values={filters} set={(k, v) => update({ [k]: v })} />
            <RangeInputs label="RMB" minKey="rmbMin" maxKey="rmbMax" values={filters} set={(k, v) => update({ [k]: v })} />
            <div>
              <label className="label">Date updated</label>
              <div className="flex items-center gap-2">
                <input className="input" type="date" value={filters.dateFrom} onChange={(e) => update({ dateFrom: e.target.value })} aria-label="Updated from" />
                <span className="text-slate-400">–</span>
                <input className="input" type="date" value={filters.dateTo} onChange={(e) => update({ dateTo: e.target.value })} aria-label="Updated to" />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="changedDays">Changed in the app</label>
              <select id="changedDays" className="input" value={filters.changedDays} onChange={(e) => update({ changedDays: e.target.value })}>
                <option value="">Any time</option>
                <option value="1">Last 24 hours</option>
                <option value="7">Last 7 days</option>
                <option value="30">Last 30 days</option>
                <option value="90">Last 90 days</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="missingPrice">Prices</label>
              <select id="missingPrice" className="input" value={filters.missingPrice || 'any'} onChange={(e) => update({ missingPrice: e.target.value === 'any' ? '' : e.target.value })}>
                <option value="any">All items</option>
                <option value="exclude">Only items with a price</option>
                <option value="only">Only items missing a price</option>
              </select>
            </div>
            {can('manager') && (
              <div>
                <label className="label" htmlFor="status">Record status</label>
                <select id="status" className="input" value={filters.status || 'active'} onChange={(e) => update({ status: e.target.value === 'active' ? '' : e.target.value })}>
                  <option value="active">Current items</option>
                  <option value="deleted">Removed from sheet</option>
                  <option value="all">Both</option>
                </select>
              </div>
            )}
            <div className="flex items-end">
              <button type="button" className="btn-ghost" onClick={() => update(Object.fromEntries(FILTER_KEYS.map((k) => [k, ''])))} disabled={!activeFilterCount}>
                <RotateCcw className="h-4 w-4" /> Clear filters
              </button>
            </div>
          </div>
        )}
      </div>

      <ErrorBox error={all.error || cargo.error || container.error} className="mb-4" />

      <div className="space-y-6">
        {categories.map((cat) => (
          <ProductTable
            key={cat}
            category={cat}
            result={results[cat].data?.groups?.[cat]}
            loading={results[cat].isFetching}
            sort={sort}
            dir={dir}
            query={q}
            onSort={onSort}
            onOpen={(p) => update({ product: String(p.id) }, { resetPages: false })}
            onPage={(page) => update({ [PAGE_PARAM[cat]]: page > 1 ? String(page) : '' }, { resetPages: false })}
          />
        ))}
      </div>

      <ProductDrawer
        productId={productId}
        onClose={() => update({ product: '' }, { resetPages: false })}
        onOpenOther={(id) => update({ product: String(id) }, { resetPages: false })}
      />
    </>
  );
}
