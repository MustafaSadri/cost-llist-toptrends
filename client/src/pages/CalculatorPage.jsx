import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Calculator, Info, RotateCcw } from 'lucide-react';
import { api } from '../lib/api.js';
import { fmtDate, fmtNumber, fmtPct, pctChange, priceDisplay } from '../lib/format.js';
import { SearchBox } from '../components/SearchBox.jsx';
import { CATEGORY_META, CategoryBadge, EmptyState, PageHeader, Spinner } from '../components/ui.jsx';

const BASES = [
  { value: 'rate', label: 'Rate (as in sheet)' },
  { value: 'dollar', label: 'Dollar × USD rate' },
  { value: 'rmb', label: 'RMB × RMB rate' },
  { value: 'manual', label: 'Enter cost manually' },
];

const n = (v) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

function Field({ label, hint, children }) {
  return (
    <div>
      <label className="label">{label}</label>
      {children}
      {hint && <p className="mt-1 text-[11px] text-slate-400">{hint}</p>}
    </div>
  );
}

/** Pure cost maths (shared by the main result and the Cargo/Container comparison). */
function compute(product, inputs) {
  let unit = 0;
  if (inputs.basis === 'manual') unit = n(inputs.manualCost);
  else if (inputs.basis === 'rate') unit = n(product?.rate);
  else if (inputs.basis === 'dollar') unit = n(product?.dollar) * n(inputs.usdToLocal);
  else if (inputs.basis === 'rmb') unit = n(product?.rmb) * n(inputs.rmbToLocal);
  const qty = Math.max(0, n(inputs.quantity));
  const duty = unit * (n(inputs.dutyPercent) / 100);
  const other = unit * (n(inputs.otherPercent) / 100);
  const landedUnit = unit + duty + other + n(inputs.freightPerUnit);
  const sellUnit = landedUnit * (1 + n(inputs.markupPercent) / 100);
  return {
    unit, duty, other, freight: n(inputs.freightPerUnit), landedUnit, sellUnit, qty,
    landedTotal: landedUnit * qty, sellTotal: sellUnit * qty, profitTotal: (sellUnit - landedUnit) * qty,
  };
}

export default function CalculatorPage() {
  const [params, setParams] = useSearchParams();
  const productId = params.get('product');
  const settings = useQuery({ queryKey: ['calc-settings'], queryFn: () => api('/admin/settings/calculator') });
  const detail = useQuery({ queryKey: ['product', productId], queryFn: () => api(`/products/${productId}`), enabled: Boolean(productId) });
  const product = detail.data?.product;
  const counterpart = detail.data?.counterpart;
  const label = settings.data?.settings?.currencyLabel || 'Rate';

  const [inputs, setInputs] = useState({
    basis: 'rate', manualCost: '', quantity: 1, usdToLocal: '', rmbToLocal: '',
    dutyPercent: '', otherPercent: '', freightPerUnit: '', markupPercent: '',
  });
  const set = (k) => (e) => setInputs((s) => ({ ...s, [k]: e.target.value }));

  useEffect(() => {
    const s = settings.data?.settings;
    if (!s) return;
    setInputs((prev) => ({
      ...prev,
      usdToLocal: prev.usdToLocal || (s.usdToLocal ? String(s.usdToLocal) : ''),
      rmbToLocal: prev.rmbToLocal || (s.rmbToLocal ? String(s.rmbToLocal) : ''),
      dutyPercent: prev.dutyPercent || (s.defaultDutyPercent ? String(s.defaultDutyPercent) : ''),
      markupPercent: prev.markupPercent || (s.defaultMarginPercent ? String(s.defaultMarginPercent) : ''),
    }));
  }, [settings.data]);

  // Pick a sensible basis when a product is chosen (Rate if present, else Dollar, else RMB).
  useEffect(() => {
    if (!product) return;
    const basis = product.rate !== null ? 'rate' : product.dollar !== null ? 'dollar' : product.rmb !== null ? 'rmb' : 'manual';
    setInputs((s) => ({ ...s, basis }));
  }, [product?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const r = useMemo(() => compute(product, inputs), [product, inputs]);
  const rc = useMemo(() => (counterpart ? compute(counterpart, inputs) : null), [counterpart, inputs]);
  const needsRate = (inputs.basis === 'dollar' && !n(inputs.usdToLocal)) || (inputs.basis === 'rmb' && !n(inputs.rmbToLocal));

  const reset = () => setInputs((s) => ({ ...s, manualCost: '', quantity: 1, otherPercent: '', freightPerUnit: '' }));

  return (
    <>
      <PageHeader title="Cost calculator" description="Work out landed cost, selling price and profit from any item's cost." />
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <div className="card p-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">1. Choose an item</h2>
            <SearchBox size="md" value="" placeholder="Search an item to load its cost…" onSubmit={() => {}} onPick={(s) => setParams({ product: String(s.id) })} />
            {detail.isLoading && <div className="mt-4"><Spinner /></div>}
            {product && (
              <div className={clsx('mt-4 rounded-xl border border-slate-200 p-4', CATEGORY_META[product.category].soft)}>
                <div className="flex flex-wrap items-center gap-2">
                  <CategoryBadge category={product.category} />
                  <span className="font-medium text-slate-900">{product.name}</span>
                </div>
                <div className="tabular mt-3 grid grid-cols-4 gap-2 text-sm">
                  <div><p className="text-xs text-slate-500">Rate</p><p className="font-semibold">{priceDisplay(product.rate, product.rateText)}</p></div>
                  <div><p className="text-xs text-slate-500">Dollar</p><p className="font-semibold">{priceDisplay(product.dollar, product.dollarText)}</p></div>
                  <div><p className="text-xs text-slate-500">RMB</p><p className="font-semibold">{priceDisplay(product.rmb, product.rmbText)}</p></div>
                  <div><p className="text-xs text-slate-500">Updated</p><p className="font-semibold">{fmtDate(product.dateUpdated)}</p></div>
                </div>
              </div>
            )}
            {!productId && <p className="mt-3 text-xs text-slate-500">Or choose “Enter cost manually” below to calculate without an item.</p>}
          </div>

          <div className="card p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">2. Costs and assumptions</h2>
              <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={reset}><RotateCcw className="h-3.5 w-3.5" />Reset</button>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Cost basis">
                <select className="input" value={inputs.basis} onChange={set('basis')}>
                  {BASES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
                </select>
              </Field>
              {inputs.basis === 'manual' ? (
                <Field label={`Unit cost (${label})`}><input className="input" type="number" inputMode="decimal" min="0" value={inputs.manualCost} onChange={set('manualCost')} /></Field>
              ) : (
                <Field label="Quantity"><input className="input" type="number" inputMode="numeric" min="0" value={inputs.quantity} onChange={set('quantity')} /></Field>
              )}
              {inputs.basis === 'manual' && (
                <Field label="Quantity"><input className="input" type="number" inputMode="numeric" min="0" value={inputs.quantity} onChange={set('quantity')} /></Field>
              )}
              <Field label={`USD → ${label} exchange rate`} hint="Used when the basis is Dollar.">
                <input className="input" type="number" inputMode="decimal" min="0" value={inputs.usdToLocal} onChange={set('usdToLocal')} />
              </Field>
              <Field label={`RMB → ${label} exchange rate`} hint="Used when the basis is RMB.">
                <input className="input" type="number" inputMode="decimal" min="0" value={inputs.rmbToLocal} onChange={set('rmbToLocal')} />
              </Field>
              <Field label="Duty / tax (%)"><input className="input" type="number" inputMode="decimal" min="0" value={inputs.dutyPercent} onChange={set('dutyPercent')} /></Field>
              <Field label="Other charges (%)" hint="Clearing, commission, handling…"><input className="input" type="number" inputMode="decimal" min="0" value={inputs.otherPercent} onChange={set('otherPercent')} /></Field>
              <Field label={`Extra freight per unit (${label})`}><input className="input" type="number" inputMode="decimal" min="0" value={inputs.freightPerUnit} onChange={set('freightPerUnit')} /></Field>
              <Field label="Profit markup (%)"><input className="input" type="number" inputMode="decimal" min="0" value={inputs.markupPercent} onChange={set('markupPercent')} /></Field>
            </div>
          </div>
        </div>

        <div className="space-y-6 lg:col-span-2">
          <div className="card sticky top-20 overflow-hidden">
            <div className="bg-slate-900 px-5 py-4 text-white">
              <p className="text-xs uppercase tracking-wide text-slate-400">Selling price per unit</p>
              <p className="tabular mt-1 text-3xl font-semibold">{fmtNumber(r.sellUnit, 2)} <span className="text-base font-normal text-slate-400">{label}</span></p>
            </div>
            {needsRate && (
              <div className="flex gap-2 border-b border-amber-200 bg-amber-50 px-5 py-3 text-xs text-amber-800">
                <Info className="h-4 w-4 shrink-0" /> Enter the exchange rate to convert this price.
              </div>
            )}
            {!product && inputs.basis !== 'manual' ? (
              <EmptyState icon={Calculator} title="Choose an item to start">Or switch the cost basis to “Enter cost manually”.</EmptyState>
            ) : (
              <dl className="tabular divide-y divide-slate-100 text-sm">
                {[
                  ['Base unit cost', r.unit],
                  [`Duty / tax (${n(inputs.dutyPercent)}%)`, r.duty],
                  [`Other charges (${n(inputs.otherPercent)}%)`, r.other],
                  ['Extra freight per unit', r.freight],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between px-5 py-2.5"><dt className="text-slate-500">{k}</dt><dd>{fmtNumber(v, 2)}</dd></div>
                ))}
                <div className="flex justify-between bg-slate-50 px-5 py-2.5 font-semibold"><dt>Landed cost per unit</dt><dd>{fmtNumber(r.landedUnit, 2)}</dd></div>
                <div className="flex justify-between px-5 py-2.5"><dt className="text-slate-500">Quantity</dt><dd>{fmtNumber(r.qty)}</dd></div>
                <div className="flex justify-between px-5 py-2.5"><dt className="text-slate-500">Total landed cost</dt><dd className="font-semibold">{fmtNumber(r.landedTotal, 2)}</dd></div>
                <div className="flex justify-between px-5 py-2.5"><dt className="text-slate-500">Total selling value</dt><dd className="font-semibold">{fmtNumber(r.sellTotal, 2)}</dd></div>
                <div className="flex justify-between bg-emerald-50 px-5 py-3 font-semibold text-emerald-800"><dt>Total profit</dt><dd>{fmtNumber(r.profitTotal, 2)}</dd></div>
              </dl>
            )}
          </div>

          {product && rc && inputs.basis !== 'manual' && (
            <div className="card p-5">
              <h3 className="text-sm font-semibold text-slate-900">Cargo vs Container for this quantity</h3>
              <p className="mt-1 text-xs text-slate-500">Same assumptions applied to both records.</p>
              <div className="tabular mt-4 grid grid-cols-2 gap-3 text-sm">
                {[[product, r], [counterpart, rc]].map(([p, res]) => (
                  <div key={p.id} className={clsx('rounded-lg p-3', CATEGORY_META[p.category].soft)}>
                    <CategoryBadge category={p.category} />
                    <p className="mt-2 text-xs text-slate-500">Landed / unit</p>
                    <p className="font-semibold">{fmtNumber(res.landedUnit, 2)}</p>
                    <p className="mt-1 text-xs text-slate-500">Total</p>
                    <p className="font-semibold">{fmtNumber(res.landedTotal, 2)}</p>
                  </div>
                ))}
              </div>
              {r.landedUnit > 0 && (
                <p className="mt-3 text-xs text-slate-600">
                  {counterpart.category} is <b>{fmtPct(pctChange(r.landedUnit, rc.landedUnit))}</b> compared with {product.category}
                  {' '}({fmtNumber(rc.landedTotal - r.landedTotal, 2)} for {fmtNumber(r.qty)} units).
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
