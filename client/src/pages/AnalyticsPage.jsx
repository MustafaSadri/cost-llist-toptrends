import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Activity, ArrowDownRight, ArrowUpRight, Clock, GitCompareArrows, Package } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../lib/api.js';
import { fmtDate, fmtInt, fmtNumber, fmtPct, timeAgo } from '../lib/format.js';
import { Badge, CATEGORY_META, CategoryBadge, EmptyState, ErrorBox, FullPageSpinner, PageHeader, StatCard } from '../components/ui.jsx';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const axis = { tick: { fontSize: 11, fill: '#64748b' }, tickLine: false };
const tooltipStyle = { borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 };
const productLink = (id) => `/?product=${id}`;

function Panel({ title, description, children, className }) {
  return (
    <section className={clsx('card p-5', className)}>
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function MoversList({ items, up }) {
  if (!items.length) return <EmptyState title="No price changes in the last 90 days" />;
  return (
    <ul className="divide-y divide-slate-100">
      {items.map((m) => (
        <li key={`${m.category}-${m.productId}`}>
          <Link to={productLink(m.productId)} className="flex items-center gap-3 py-2.5 hover:bg-slate-50">
            <CategoryBadge category={m.category} />
            <span className="min-w-0 flex-1 truncate text-sm text-slate-800">{m.name}</span>
            <span className="tabular hidden text-xs text-slate-500 sm:inline">{fmtNumber(m.before)} → {fmtNumber(m.after)}</span>
            <span className={clsx('tabular inline-flex w-20 items-center justify-end gap-0.5 text-sm font-semibold', up ? 'text-rose-600' : 'text-emerald-600')}>
              {up ? <ArrowUpRight className="h-4 w-4" /> : <ArrowDownRight className="h-4 w-4" />}{fmtPct(m.changePct)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function AnalyticsPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ['analytics'], queryFn: () => api('/analytics'), refetchInterval: 120_000 });
  if (isLoading) return <FullPageSpinner />;
  if (error) return <ErrorBox error={error} />;

  const t = { CARGO: data.totals.CARGO || {}, CONTAINER: data.totals.CONTAINER || {} };

  // Build the last 12 months, filling gaps with zero.
  const now = new Date();
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return { key, label: `${MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, CARGO: 0, CONTAINER: 0 };
  });
  for (const m of data.monthly) {
    const row = months.find((x) => x.key === m.month);
    if (row) row[m.category] = m.n;
  }

  const days = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(Date.now() - (29 - i) * 86400000);
    const key = d.toISOString().slice(0, 10);
    return { key, label: `${d.getDate()} ${MONTHS[d.getMonth()]}`, added: 0, modified: 0, deleted: 0, restored: 0 };
  });
  for (const a of data.activity) {
    const row = days.find((x) => x.key === a.day);
    if (row) row[a.change_type] = a.n;
  }
  const changes30 = data.activity.reduce((s, a) => s + a.n, 0);

  return (
    <>
      <PageHeader title="Analytics" description="Overview of the cost list, price movements and update activity." />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Cargo items" value={fmtInt(t.CARGO.active)} sub={`${fmtInt(t.CARGO.updated30d)} updated in last 30 days`} icon={CATEGORY_META.CARGO.icon} tone="sky" />
        <StatCard label="Container items" value={fmtInt(t.CONTAINER.active)} sub={`${fmtInt(t.CONTAINER.updated30d)} updated in last 30 days`} icon={CATEGORY_META.CONTAINER.icon} tone="amber" />
        <StatCard label="Changes (30 days)" value={fmtInt(changes30)} sub={`${fmtInt((t.CARGO.changed7d || 0) + (t.CONTAINER.changed7d || 0))} items changed this week`} icon={Activity} tone="brand" />
        <StatCard label="In both categories" value={fmtInt(data.crossCategory.count)} sub="Same item name in Cargo and Container" icon={GitCompareArrows} tone="green" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Items by month last updated" description="Based on the DATE UPDATED column (last 12 months).">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={months} margin={{ top: 4, right: 4, left: -16, bottom: 0 }}>
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" {...axis} axisLine={{ stroke: '#cbd5e1' }} interval="preserveStartEnd" />
                <YAxis {...axis} axisLine={false} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: '#f1f5f9' }} />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="CARGO" name="Cargo" fill={CATEGORY_META.CARGO.color} radius={[3, 3, 0, 0]} />
                <Bar dataKey="CONTAINER" name="Container" fill={CATEGORY_META.CONTAINER.color} radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Changes detected by sync" description="New, modified and removed rows over the last 30 days.">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={days} margin={{ top: 4, right: 4, left: -16, bottom: 0 }}>
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" {...axis} axisLine={{ stroke: '#cbd5e1' }} minTickGap={20} />
                <YAxis {...axis} axisLine={false} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: '#f1f5f9' }} />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="added" name="Added" stackId="a" fill="#10b981" />
                <Bar dataKey="modified" name="Modified" stackId="a" fill="#6366f1" />
                <Bar dataKey="restored" name="Restored" stackId="a" fill="#f59e0b" />
                <Bar dataKey="deleted" name="Removed" stackId="a" fill="#f43f5e" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Biggest price increases" description="Latest change per item, last 90 days.">
          <MoversList items={data.movers.increases} up />
        </Panel>
        <Panel title="Biggest price decreases" description="Latest change per item, last 90 days.">
          <MoversList items={data.movers.decreases} />
        </Panel>

        <Panel title="Cargo vs Container price gaps" description="Items that exist in both tabs, largest difference first." className="lg:col-span-2">
          {data.crossCategory.items.length === 0 ? (
            <EmptyState icon={GitCompareArrows} title="No items with comparable prices in both categories" />
          ) : (
            <div className="-mx-5 overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-5 py-2 text-left font-medium">Item</th>
                    <th className="px-5 py-2 text-right font-medium">Compared</th>
                    <th className="px-5 py-2 text-right font-medium text-sky-700">Cargo</th>
                    <th className="px-5 py-2 text-right font-medium text-amber-700">Container</th>
                    <th className="px-5 py-2 text-right font-medium">Container vs Cargo</th>
                  </tr>
                </thead>
                <tbody className="tabular divide-y divide-slate-100">
                  {data.crossCategory.items.map((c) => (
                    <tr key={c.cargoId} className="hover:bg-slate-50">
                      <td className="px-5 py-2"><Link className="text-slate-800 hover:text-brand-700" to={productLink(c.cargoId)}>{c.name}</Link></td>
                      <td className="px-5 py-2 text-right capitalize text-slate-500">{c.field}</td>
                      <td className="px-5 py-2 text-right">{fmtNumber(c.cargo)}</td>
                      <td className="px-5 py-2 text-right">{fmtNumber(c.container)}</td>
                      <td className={clsx('px-5 py-2 text-right font-semibold', c.diffPct > 0 ? 'text-rose-600' : 'text-emerald-600')}>{fmtPct(c.diffPct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Recent changes" description="Latest changes picked up from Google Sheets.">
          {data.recentChanges.length === 0 ? (
            <EmptyState icon={Activity} title="No changes yet">Changes appear here after the first import.</EmptyState>
          ) : (
            <ul className="-my-1 max-h-96 divide-y divide-slate-100 overflow-y-auto">
              {data.recentChanges.map((c) => (
                <li key={c.id}>
                  <Link to={productLink(c.productId)} className="flex items-center gap-3 py-2 hover:bg-slate-50">
                    <Badge tone={{ added: 'green', modified: 'blue', deleted: 'red', restored: 'amber' }[c.type]} className="w-20 justify-center">{c.type}</Badge>
                    <CategoryBadge category={c.category} />
                    <span className="min-w-0 flex-1 truncate text-sm text-slate-800">{c.name}</span>
                    <span className="shrink-0 text-xs text-slate-400">{timeAgo(c.at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Oldest prices" description="Items whose DATE UPDATED is the oldest. Consider re-checking these costs.">
          {data.stale.length === 0 ? (
            <EmptyState icon={Clock} title="No dated items" />
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.stale.map((s) => (
                <li key={s.id}>
                  <Link to={productLink(s.id)} className="flex items-center gap-3 py-2 hover:bg-slate-50">
                    <CategoryBadge category={s.category} />
                    <span className="min-w-0 flex-1 truncate text-sm text-slate-800">{s.name}</span>
                    <span className="tabular shrink-0 text-xs text-slate-500">{fmtDate(s.dateUpdated)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Data quality" className="lg:col-span-2">
          <div className="grid gap-4 sm:grid-cols-2">
            {['CARGO', 'CONTAINER'].map((cat) => (
              <div key={cat} className={clsx('rounded-lg p-4', CATEGORY_META[cat].soft)}>
                <CategoryBadge category={cat} />
                <dl className="tabular mt-3 grid grid-cols-2 gap-y-2 text-sm">
                  <dt className="text-slate-500">Items without any price</dt><dd className="text-right font-medium">{fmtInt(t[cat].noPrice)}</dd>
                  <dt className="text-slate-500">Removed from sheet</dt><dd className="text-right font-medium">{fmtInt(t[cat].deleted)}</dd>
                  <dt className="text-slate-500">Newest date</dt><dd className="text-right font-medium">{fmtDate(t[cat].latestDate)}</dd>
                  <dt className="text-slate-500">Average rate</dt><dd className="text-right font-medium">{fmtNumber(t[cat].avgRate)}</dd>
                </dl>
              </div>
            ))}
          </div>
          {!t.CARGO.active && !t.CONTAINER.active && (
            <EmptyState icon={Package} title="No data yet">Run the first sync from the Sync status page.</EmptyState>
          )}
        </Panel>
      </div>
    </>
  );
}
