import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../lib/api.js';
import { fmtDateTime } from '../lib/format.js';
import { ErrorBox, FullPageSpinner, PageHeader } from '../components/ui.jsx';

const FIELDS = [
  { key: 'currencyLabel', label: 'Local currency label', hint: 'Shown in the calculator, e.g. PKR, INR, AED.', type: 'text' },
  { key: 'usdToLocal', label: '1 US Dollar = ? local currency', type: 'number' },
  { key: 'rmbToLocal', label: '1 RMB = ? local currency', type: 'number' },
  { key: 'defaultDutyPercent', label: 'Default duty / tax %', type: 'number' },
  { key: 'defaultMarginPercent', label: 'Default profit markup %', type: 'number' },
];

export default function AdminSettingsPage() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ['calc-settings'], queryFn: () => api('/admin/settings/calculator') });
  const [form, setForm] = useState(null);
  useEffect(() => {
    if (data) setForm(Object.fromEntries(FIELDS.map((f) => [f.key, String(data.settings[f.key] ?? '')])));
  }, [data]);

  const save = useMutation({
    mutationFn: (body) => api('/admin/settings/calculator', { method: 'PUT', body }),
    onSuccess: () => { toast.success('Settings saved'); qc.invalidateQueries({ queryKey: ['calc-settings'] }); },
    onError: (e) => toast.error(e.message),
  });

  if (isLoading || !form) return error ? <ErrorBox error={error} /> : <FullPageSpinner />;

  const submit = (e) => {
    e.preventDefault();
    save.mutate({
      currencyLabel: form.currencyLabel.trim() || 'Rate',
      usdToLocal: Number(form.usdToLocal) || 0,
      rmbToLocal: Number(form.rmbToLocal) || 0,
      defaultDutyPercent: Number(form.defaultDutyPercent) || 0,
      defaultMarginPercent: Number(form.defaultMarginPercent) || 0,
    });
  };

  return (
    <>
      <PageHeader title="Settings" description="Default values used by the cost calculator for everyone." />
      <form onSubmit={submit} className="card max-w-2xl space-y-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          {FIELDS.map((f) => (
            <div key={f.key}>
              <label className="label" htmlFor={f.key}>{f.label}</label>
              <input id={f.key} className="input" type={f.type} step="any" min={f.type === 'number' ? 0 : undefined}
                value={form[f.key]} onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))} />
              {f.hint && <p className="mt-1 text-[11px] text-slate-400">{f.hint}</p>}
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between border-t border-slate-100 pt-4">
          <p className="text-xs text-slate-500">Last saved: {fmtDateTime(data.updatedAt)}</p>
          <button type="submit" className="btn-primary" disabled={save.isPending}>Save settings</button>
        </div>
      </form>
    </>
  );
}
