'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Search, Trash2, UserCog } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Select } from '@/components/ui/form';
import { Alert } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { formatDate } from '@/lib/utils';
import { can, type PermissionCode } from '@/lib/permissions';
import type { UserRow } from './settings-types';

type RoleCode = 'ADMIN' | 'WAREHOUSE_MANAGER' | 'WAREHOUSE_STAFF' | 'ACCOUNTANT';
const ROLE_OPTIONS: { code: RoleCode; label: string }[] = [{ code: 'ADMIN', label: 'Administrator' }, { code: 'WAREHOUSE_MANAGER', label: 'Warehouse Manager' }, { code: 'WAREHOUSE_STAFF', label: 'Warehouse Staff' }, { code: 'ACCOUNTANT', label: 'Accountant' }];

const ROLE_CAPS: { label: string; view: PermissionCode; full?: PermissionCode }[] = [
  { label: 'Products & catalogue', view: 'products.read', full: 'products.write' },
  { label: 'Inventory & stock', view: 'inventory.read', full: 'inventory.receive' },
  { label: 'Orders', view: 'orders.read', full: 'orders.write' },
  { label: 'Picking & packing', view: 'orders.read', full: 'orders.pick' },
  { label: 'Dispatch & shipping', view: 'shipping.read', full: 'orders.dispatch' },
  { label: 'Returns', view: 'returns.read', full: 'returns.receive' },
  { label: 'Accounts & expenses', view: 'reports.financial', full: 'reports.financial' },
  { label: 'Reports', view: 'reports.read', full: 'reports.financial' },
  { label: 'Customers & suppliers', view: 'customers.read', full: 'customers.write' },
  { label: 'Users & settings', view: 'users.manage', full: 'users.manage' },
  { label: 'Integrations & backups', view: 'integrations.manage', full: 'integrations.manage' },
];

export function UsersTab({ users, currentUserId }: { users: UserRow[]; currentUserId: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<UserRow | null>(null);
  const [deactivating, setDeactivating] = React.useState<UserRow | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const filteredUsers = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => [u.name, u.email, u.role.name, u.isActive ? 'active' : 'inactive'].some((v) => v.toLowerCase().includes(q)));
  }, [users, search]);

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
          <div className="relative mb-3 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden="true" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search users by name, email, role or status" className="pl-9" aria-label="Search users" />
          </div>
          <div className="overflow-x-auto rounded-xl border border-neutral-200">
            <table className="data-table">
              <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Last sign-in</th><th className="text-right">Actions</th></tr></thead>
              <tbody>
                {filteredUsers.length === 0 ? (
                  <tr><td colSpan={6} className="py-6 text-center text-sm text-neutral-500">No users match this search.</td></tr>
                ) : null}
                {filteredUsers.map((u) => (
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
          <div className="mt-5">
            <h3 className="text-sm font-semibold text-ink">Permissions by role</h3>
            <p className="mt-0.5 text-xs text-neutral-500">Roles are fixed. To change a person&apos;s access, click Edit and choose another role.</p>
            <div className="mt-3 overflow-x-auto rounded-xl border border-neutral-200">
              <table className="data-table">
                <thead><tr><th>Area</th>{ROLE_OPTIONS.map((r) => <th key={r.code} className="text-center">{r.label}</th>)}</tr></thead>
                <tbody>
                  {ROLE_CAPS.map((cap) => (
                    <tr key={cap.label}>
                      <td className="text-sm font-medium">{cap.label}</td>
                      {ROLE_OPTIONS.map((r) => {
                        const level = can(r.code, cap.full ?? cap.view) ? 'Yes' : can(r.code, cap.view) ? 'View' : '—';
                        return <td key={r.code} className={`text-center text-xs font-semibold ${level === '—' ? 'text-neutral-400' : level === 'View' ? 'text-neutral-600' : 'text-emerald-700'}`}>{level}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[11px] text-neutral-500">Yes = full or action access for this area. View = read only. — = no access.</p>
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
