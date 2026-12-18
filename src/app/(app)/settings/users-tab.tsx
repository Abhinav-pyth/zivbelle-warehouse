'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash2, UserCog } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Select } from '@/components/ui/form';
import { Alert } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { formatDate } from '@/lib/utils';
import type { UserRow } from './settings-types';

const ROLE_OPTIONS = [{ code: 'ADMIN', label: 'Administrator' }, { code: 'WAREHOUSE_MANAGER', label: 'Warehouse Manager' }, { code: 'WAREHOUSE_STAFF', label: 'Warehouse Staff' }, { code: 'ACCOUNTANT', label: 'Accountant' }];

export function UsersTab({ users, currentUserId }: { users: UserRow[]; currentUserId: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<UserRow | null>(null);
  const [deactivating, setDeactivating] = React.useState<UserRow | null>(null);
  const [busy, setBusy] = React.useState(false);

  async function deactivate() {
    if (!deactivating) return;
    setBusy(true);
    try { await apiFetch(`/api/users/${deactivating.id}`, { method: 'DELETE' }); toast(`${deactivating.name} deactivated and signed out.`, 'success'); setDeactivating(null); router.refresh(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Could not deactivate user.', 'error'); } finally { setBusy(false); }
  }

  return (
    <>
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3">
          <div><CardTitle>Users</CardTitle><CardDescription>Roles decide what each person can do. Passwords are stored only as bcrypt hashes. Warehouse staff cannot open this page.</CardDescription></div>
          <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus /> New user</Button>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-xl border border-neutral-200">
            <table className="data-table">
              <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Last sign-in</th><th className="text-right">Actions</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td><p className="font-semibold">{u.name}</p>{u.id === currentUserId ? <span className="text-[11px] text-neutral-500">This is your account</span> : null}</td>
                    <td className="text-sm">{u.email}</td>
                    <td><Badge variant={u.role.code === 'ADMIN' ? 'default' : u.role.code === 'WAREHOUSE_MANAGER' ? 'info' : 'neutral'}>{u.role.name}</Badge></td>
                    <td><Badge variant={u.isActive ? 'success' : 'muted'}>{u.isActive ? 'Active' : 'Inactive'}</Badge></td>
                    <td className="whitespace-nowrap text-xs">{u.lastLoginAt ? formatDate(u.lastLoginAt, true) : 'Never'}</td>
                    <td><div className="flex justify-end gap-1"><Button size="sm" variant="ghost" onClick={() => { setEditing(u); setFormOpen(true); }}><UserCog /> Edit</Button>{u.id !== currentUserId && u.isActive ? <Button size="sm" variant="ghost" className="text-red-700 hover:bg-red-50" onClick={() => setDeactivating(u)}><Trash2 /> Deactivate</Button> : null}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3.5"><p className="text-xs font-bold uppercase tracking-wide">Administrator</p><p className="mt-1 text-xs leading-relaxed text-neutral-600">Full access. Manages users, products, stock counts, approvals, financial reports and integrations.</p></div>
            <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3.5"><p className="text-xs font-bold uppercase tracking-wide">Warehouse Manager</p><p className="mt-1 text-xs leading-relaxed text-neutral-600">Manages products, inventory, orders, dispatch, returns approval and operational/financial reports. No user or settings access.</p></div>
            <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3.5"><p className="text-xs font-bold uppercase tracking-wide">Warehouse Staff</p><p className="mt-1 text-xs leading-relaxed text-neutral-600">Scans, receives stock, picks, packs, counts and receives returns. Cannot delete products, adjust stock, approve counts/returns or change settings.</p></div>
            <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3.5"><p className="text-xs font-bold uppercase tracking-wide">Accountant</p><p className="mt-1 text-xs leading-relaxed text-neutral-600">Accounts, financial reports, orders and returns in read mode only. No stock, settings or user access.</p></div>
          </div>
        </CardContent>
      </Card>
      {formOpen ? <UserFormDialog key={editing?.id ?? 'new'} user={editing} currentUserId={currentUserId} onClose={() => setFormOpen(false)} onSaved={(msg) => { toast(msg, 'success'); setFormOpen(false); router.refresh(); }} /> : null}
      <Dialog open={Boolean(deactivating)} onClose={() => setDeactivating(null)} title="Deactivate user?" description="The user is signed out immediately and cannot sign in again." size="sm" footer={<><Button variant="secondary" onClick={() => setDeactivating(null)}>Cancel</Button><Button variant="destructive" loading={busy} onClick={deactivate}><Trash2 /> Deactivate user</Button></>}>
        <p className="text-sm text-neutral-700">Deactivate <span className="font-semibold">{deactivating?.name}</span> ({deactivating?.email})? Their audit history is kept.</p>
      </Dialog>
    </>
  );
}

function UserFormDialog({ user, currentUserId, onClose, onSaved }: { user: UserRow | null; currentUserId: string; onClose: () => void; onSaved: (message: string) => void }) {
  const isEdit = Boolean(user);
  const [name, setName] = React.useState(user?.name ?? '');
  const [email, setEmail] = React.useState(user?.email ?? '');
  const [roleCode, setRoleCode] = React.useState(user?.role.code ?? 'WAREHOUSE_STAFF');
  const [password, setPassword] = React.useState('');
  const [isActive, setIsActive] = React.useState(user?.isActive ?? true);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const isSelf = user?.id === currentUserId;

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('');
    if (!isEdit && (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password))) { setError('Password must be at least 8 characters and contain a letter and a number.'); return; }
    if (isEdit && password && (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password))) { setError('New password must be at least 8 characters and contain a letter and a number.'); return; }
    setBusy(true);
    try {
      if (isEdit) {
        const payload: Record<string, unknown> = { name, email, roleCode, isActive };
        if (password) payload.password = password;
        await apiFetch(`/api/users/${user!.id}`, { method: 'PUT', json: payload });
        onSaved(password ? `${name} updated. Their other sessions were signed out.` : `${name} updated.`);
      } else {
        await apiFetch('/api/users', { method: 'POST', json: { name, email, password, roleCode, isActive } });
        onSaved(`User ${name} created as ${ROLE_OPTIONS.find((r) => r.code === roleCode)?.label}.`);
      }
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save user.'); } finally { setBusy(false); }
  }

  return (
    <Dialog open onClose={onClose} title={isEdit ? `Edit ${user?.name}` : 'New user'} size="md">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="u-name"><Input id="u-name" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Email address" htmlFor="u-email"><Input id="u-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" /></Field>
          <Field label="Role" htmlFor="u-role" hint={isSelf ? 'You cannot remove your own administrator role.' : 'Choose the minimum access needed for the job.'}><Select id="u-role" value={roleCode} disabled={isSelf} onChange={(e) => setRoleCode(e.target.value)}>{ROLE_OPTIONS.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}</Select></Field>
          <Field label={isEdit ? 'New password (leave blank to keep)' : 'Temporary password'} htmlFor="u-pass" hint="At least 8 characters with a letter and a number."><Input id="u-pass" type="password" required={!isEdit} minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium"><Checkbox checked={isActive} disabled={isSelf} onChange={(e) => setIsActive(e.target.checked)} /> Account is active (can sign in)</label>
        {isEdit ? <p className="text-xs text-neutral-500">Changing the password or deactivating the account signs the user out on all devices.</p> : null}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>{isEdit ? 'Save changes' : 'Create user'}</Button></div>
      </form>
    </Dialog>
  );
}
