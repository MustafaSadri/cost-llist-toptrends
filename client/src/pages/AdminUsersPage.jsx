import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { KeyRound, Pencil, Trash2, UserPlus } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { timeAgo } from '../lib/format.js';
import { Badge, ErrorBox, FullPageSpinner, Modal, PageHeader, Spinner } from '../components/ui.jsx';

const ROLE_INFO = {
  admin: { tone: 'brand', text: 'Everything: users, settings, Sync now' },
  manager: { tone: 'blue', text: 'Search, analytics, Excel export, sync status' },
  viewer: { tone: 'slate', text: 'Search, product details, calculator' },
};

function UserForm({ initial, onSubmit, pending, isNew }) {
  const [form, setForm] = useState(initial);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <form id="user-form" className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSubmit(form); }}>
      {isNew && (
        <div><label className="label" htmlFor="u-email">Email (used to sign in)</label>
          <input id="u-email" className="input" type="email" required value={form.email} onChange={set('email')} autoComplete="off" /></div>
      )}
      <div><label className="label" htmlFor="u-name">Full name</label>
        <input id="u-name" className="input" required value={form.name} onChange={set('name')} /></div>
      <div>
        <label className="label" htmlFor="u-role">Role</label>
        <select id="u-role" className="input" value={form.role} onChange={set('role')}>
          {Object.keys(ROLE_INFO).map((r) => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>)}
        </select>
        <p className="mt-1 text-xs text-slate-500">{ROLE_INFO[form.role].text}</p>
      </div>
      <div>
        <label className="label" htmlFor="u-pw">{isNew ? 'Temporary password' : 'New password (leave empty to keep)'}</label>
        <input id="u-pw" className="input" type="text" required={isNew} minLength={8} value={form.password} onChange={set('password')} autoComplete="new-password" />
        <p className="mt-1 text-xs text-slate-500">At least 8 characters with letters and numbers. Share it privately; the user can change it after signing in.</p>
      </div>
      {pending && <Spinner />}
    </form>
  );
}

export default function AdminUsersPage() {
  const { user: me } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ['users'], queryFn: () => api('/admin/users') });
  const [editing, setEditing] = useState(null); // null | 'new' | user

  const done = (msg) => { toast.success(msg); setEditing(null); qc.invalidateQueries({ queryKey: ['users'] }); };
  const create = useMutation({ mutationFn: (f) => api('/admin/users', { method: 'POST', body: f }), onSuccess: () => done('User created'), onError: (e) => toast.error(e.message) });
  const update = useMutation({
    mutationFn: ({ id, ...body }) => api(`/admin/users/${id}`, { method: 'PATCH', body }),
    onSuccess: () => done('User updated'),
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({ mutationFn: (id) => api(`/admin/users/${id}`, { method: 'DELETE' }), onSuccess: () => done('User deleted'), onError: (e) => toast.error(e.message) });

  if (isLoading) return <FullPageSpinner />;
  if (error) return <ErrorBox error={error} />;

  const submit = (f) => {
    if (editing === 'new') create.mutate(f);
    else update.mutate({ id: editing.id, name: f.name, role: f.role, ...(f.password ? { password: f.password } : {}) });
  };

  return (
    <>
      <PageHeader
        title="Users & roles"
        description="Create accounts for your team and choose what each person can do."
        actions={<button type="button" className="btn-primary" onClick={() => setEditing('new')}><UserPlus className="h-4 w-4" />Add user</button>}
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        {Object.entries(ROLE_INFO).map(([r, i]) => (
          <div key={r} className="card p-3 text-xs text-slate-600"><Badge tone={i.tone} className="mb-1 capitalize">{r}</Badge><p>{i.text}</p></div>
        ))}
      </div>
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-100 text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5 text-left font-semibold">User</th>
                <th className="px-4 py-2.5 text-left font-semibold">Role</th>
                <th className="px-4 py-2.5 text-left font-semibold">Status</th>
                <th className="hidden px-4 py-2.5 text-left font-semibold sm:table-cell">Last sign-in</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{u.name}{u.id === me.id && <span className="ml-2 text-xs text-slate-400">(you)</span>}</p>
                    <p className="text-xs text-slate-500">{u.email}</p>
                  </td>
                  <td className="px-4 py-3"><Badge tone={ROLE_INFO[u.role].tone} className="capitalize">{u.role}</Badge></td>
                  <td className="px-4 py-3">
                    {u.isActive ? <Badge tone="green">Active</Badge> : <Badge tone="red">Deactivated</Badge>}
                  </td>
                  <td className="hidden px-4 py-3 text-slate-500 sm:table-cell">{timeAgo(u.lastLoginAt)}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      <button type="button" className="btn-ghost px-2 py-1" title="Edit / reset password" onClick={() => setEditing(u)}><Pencil className="h-4 w-4" /></button>
                      {u.id !== me.id && (
                        <>
                          <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => update.mutate({ id: u.id, isActive: !u.isActive })}>
                            {u.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                          <button type="button" className="btn-ghost px-2 py-1 text-rose-600 hover:bg-rose-50" title="Delete"
                            onClick={() => window.confirm(`Delete ${u.name}? This cannot be undone.`) && remove.mutate(u.id)}>
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500"><KeyRound className="h-3.5 w-3.5" />Changing a role, password or status signs that user out of all devices.</p>

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Add user' : `Edit ${editing?.name || ''}`}
        footer={<>
          <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
          <button type="submit" form="user-form" className="btn-primary" disabled={create.isPending || update.isPending}>Save</button>
        </>}
      >
        {editing && (
          <UserForm
            key={editing === 'new' ? 'new' : editing.id}
            isNew={editing === 'new'}
            pending={create.isPending || update.isPending}
            initial={editing === 'new' ? { email: '', name: '', role: 'viewer', password: '' } : { name: editing.name, role: editing.role, password: '' }}
            onSubmit={submit}
          />
        )}
      </Modal>
    </>
  );
}
