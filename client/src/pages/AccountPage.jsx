import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { PageHeader } from '../components/ui.jsx';

export default function AccountPage() {
  const { user } = useAuth();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const change = useMutation({
    mutationFn: (b) => api('/auth/change-password', { method: 'POST', body: b }),
    onSuccess: () => { toast.success('Password changed. Other devices have been signed out.'); setForm({ currentPassword: '', newPassword: '', confirm: '' }); },
    onError: (e) => toast.error(e.message),
  });
  const submit = (e) => {
    e.preventDefault();
    if (form.newPassword !== form.confirm) return toast.error('The new passwords do not match.');
    change.mutate({ currentPassword: form.currentPassword, newPassword: form.newPassword });
  };
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <>
      <PageHeader title="My account" description={`${user.name} · ${user.email} · ${user.role}`} />
      <form onSubmit={submit} className="card max-w-md space-y-4 p-5">
        <h2 className="text-sm font-semibold">Change password</h2>
        <div><label className="label" htmlFor="cur">Current password</label><input id="cur" className="input" type="password" required autoComplete="current-password" value={form.currentPassword} onChange={set('currentPassword')} /></div>
        <div><label className="label" htmlFor="np">New password</label><input id="np" className="input" type="password" required minLength={8} autoComplete="new-password" value={form.newPassword} onChange={set('newPassword')} />
          <p className="mt-1 text-[11px] text-slate-400">At least 8 characters with letters and numbers.</p></div>
        <div><label className="label" htmlFor="cp">Confirm new password</label><input id="cp" className="input" type="password" required autoComplete="new-password" value={form.confirm} onChange={set('confirm')} /></div>
        <button type="submit" className="btn-primary w-full" disabled={change.isPending}>Update password</button>
      </form>
    </>
  );
}
