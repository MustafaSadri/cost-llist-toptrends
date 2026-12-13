import { useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtDate, fmtNumber, PRICE_FIELDS } from '../lib/format.js';
import { Segmented } from './ui.jsx';

export default function HistoryChart({ history, color }) {
  const available = PRICE_FIELDS.filter((f) => history.some((h) => typeof h[f.key] === 'number'));
  const [field, setField] = useState(available[0]?.key || 'rate');
  const data = history
    .filter((h) => typeof h[field] === 'number')
    .map((h, i) => ({ i, label: h.dateUpdated ? fmtDate(h.dateUpdated) : fmtDate(h.observedAt?.slice(0, 10)), value: h[field] }));
  if (data.length < 2) return null;
  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900">Price trend</h3>
        {available.length > 1 && (
          <Segmented value={field} onChange={setField} options={available.map((f) => ({ value: f.key, label: f.label }))} />
        )}
      </div>
      <div className="h-52">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} minTickGap={24} />
            <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} width={56} tickFormatter={(v) => fmtNumber(v)} domain={['auto', 'auto']} />
            <Tooltip formatter={(v) => [fmtNumber(v), PRICE_FIELDS.find((f) => f.key === field).label]} contentStyle={{ borderRadius: 8, borderColor: '#e2e8f0', fontSize: 12 }} />
            <Line type="monotone" dataKey="value" stroke={color} strokeWidth={2.25} dot={{ r: 3, fill: color }} activeDot={{ r: 5 }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
