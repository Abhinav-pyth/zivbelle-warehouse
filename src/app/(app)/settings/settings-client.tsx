'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Activity, Archive, Building2, Cloud, CloudUpload, Download, ExternalLink, Plug, Plus, RotateCcw, Save, SlidersHorizontal, Trash2, Unplug, UserCog, Users } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import type { SkuSettings } from '@/lib/sku';
import { MENU_GROUPS, MENU_ITEMS, type AppConfig, type MenuKey } from '@/lib/app-config';
import { cn, formatDate } from '@/lib/utils';

type Tab = 'users' | 'config' | 'sku' | 'integrations' | 'activity' | 'backups';
interface FlipkartLog { id: string; action: string; details: unknown; createdAt: string }
interface UserRow { id: string; name: string; email: string; isActive: boolean; lastLoginAt: string | null; createdAt: string; role: { code: string; name: string } }
interface CompanyInfo { name: string; address: string; gstin: string; phone: string; email: string }
interface OnedriveStatus { configured: boolean; missing: string[]; connected: boolean; viaEnvToken: boolean; accountName: string | null; accountEmail: string | null; connectedAt: string | null; folder: string; redirectUri: string }
interface LastUpload { fileName: string; webUrl: string | null; at: string }
interface BackupNotice { kind: 'success' | 'error'; text: string }
interface IntegrationRow { id: string; key: string; name: string; provider: string; isEnabled: boolean; canEnable: boolean; statusNote: string; adapterRegistered: boolean; liveSyncConfigured?: boolean; lastSyncAt?: string | null; lastSyncSummary?: string | null }
interface LogRow { id: string; createdAt: string; user: { name: string; email: string } | null; action: string; entityType: string; entityId: string | null; details: unknown }
interface InitialData {
  users: UserRow[]; skuRules: SkuSettings; companyInfo: CompanyInfo; categories: { id: string; name: string; code: string }[]; colours: { id: string; name: string; code: string }[];
  integrations: IntegrationRow[]; website: { webhookPath: string; secretConfigured: boolean }; logs: LogRow[]; availableAdapters: string[];
  backups: string[]; flipkartRecent: FlipkartLog[];
}
const ROLE_OPTIONS = [{ code: 'ADMIN', label: 'Administrator' }, { code: 'WAREHOUSE_MANAGER', label: 'Warehouse Manager' }, { code: 'WAREHOUSE_STAFF', label: 'Warehouse Staff' }, { code: 'ACCOUNTANT', label: 'Accountant' }];

export function SettingsClient({ currentUserId, initial, initialTab, notice, onedrive, lastUpload, appConfig }: { currentUserId: string; initial: InitialData; initialTab: Tab; notice: BackupNotice | null; onedrive: OnedriveStatus; lastUpload: LastUpload | null; appConfig: AppConfig }) {
  const { toast } = useToast();
  const [tab, setTab] = React.useState<Tab>(initialTab);
  const tabs: { key: Tab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: 'users', label: 'Users', icon: Users },
    { key: 'config', label: 'App configuration', icon: SlidersHorizontal },
    { key: 'sku', label: 'SKU rules & company', icon: Building2 },
    { key: 'integrations', label: 'Integrations', icon: Plug },
    { key: 'activity', label: 'Recent activity', icon: Activity },
    { key: 'backups', label: 'Backup & restore', icon: Archive },
  ];
  return (
    <div>
      <PageHeader title="Users & Settings" description="Administrator area: staff accounts and roles, app branding, menu and options, company details, SKU rules, integrations and recent audit activity." />
      <div className="mb-4 flex flex-wrap gap-1.5">
        {tabs.map((t) => <button key={t.key} type="button" onClick={() => setTab(t.key)} className={cn('inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors', tab === t.key ? 'border-ink bg-ink text-white' : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400')}><t.icon className="h-4 w-4" /> {t.label}</button>)}
      </div>
      {tab === 'users' ? <UsersTab users={initial.users} currentUserId={currentUserId} /> : null}
      {tab === 'config' ? <AppConfigTab initialConfig={appConfig} companyInfo={initial.companyInfo} /> : null}
      {tab === 'sku' ? <SkuCompanyTab initial={initial} /> : null}
      {tab === 'integrations' ? <IntegrationsTab initial={initial.integrations} website={initial.website} availableAdapters={initial.availableAdapters} flipkartRecent={initial.flipkartRecent} /> : null}
      {tab === 'activity' ? <ActivityTab logs={initial.logs} /> : null}
      {tab === 'backups' ? <BackupsTab backups={initial.backups} onedrive={onedrive} notice={notice} lastUpload={lastUpload} defaultAutoUpload={appConfig.options.backupAutoUpload} /> : null}
    </div>
  );
}

function AppConfigTab({ initialConfig, companyInfo }: { initialConfig: AppConfig; companyInfo: CompanyInfo }) {
  const router = useRouter();
  const { toast } = useToast();
  const [config, setConfig] = React.useState<AppConfig>(initialConfig);
  const [company, setCompany] = React.useState<CompanyInfo>(companyInfo);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [resetOpen, setResetOpen] = React.useState(false);
  const setText = (key: 'appName' | 'brandWord' | 'brandInitials' | 'brandTagline' | 'footerNote' | 'loginTitle' | 'loginSubtitle' | 'announcement', value: string) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
  };
  const setOption = <K extends keyof AppConfig['options']>(key: K, value: AppConfig['options'][K]) => {
    setConfig((prev) => ({ ...prev, options: { ...prev.options, [key]: value } }));
  };
  const setGroupLabel = (key: string, value: string) => {
    setConfig((prev) => {
      const groupLabels = { ...prev.groupLabels };
      if (value.trim()) groupLabels[key as keyof typeof prev.groupLabels] = value;
      else delete groupLabels[key as keyof typeof prev.groupLabels];
      return { ...prev, groupLabels };
    });
  };
  const setMenu = (key: MenuKey, patch: { label?: string; hidden?: boolean; order?: string }) => {
    setConfig((prev) => {
      const current = prev.menu[key] ?? {};
      const entry = { ...current };
      if (patch.label !== undefined) {
        const label = patch.label.trim().slice(0, 40);
        if (label) entry.label = label; else delete entry.label;
      }
      if (patch.hidden !== undefined) {
        if (patch.hidden) entry.hidden = true; else delete entry.hidden;
      }
      if (patch.order !== undefined) {
        if (patch.order.trim() === '' || !Number.isFinite(Number(patch.order))) delete entry.order;
        else entry.order = Math.min(999, Math.max(0, Math.round(Number(patch.order))));
      }
      const menu = { ...prev.menu };
      if (Object.keys(entry).length) menu[key] = entry; else delete menu[key];
      const item = MENU_ITEMS.find((i) => i.key === key);
      const landingHidden = Boolean(patch.hidden && item && prev.options.landingPath === item.href);
      return { ...prev, menu, options: landingHidden ? { ...prev.options, landingPath: '/dashboard' } : prev.options };
    });
  };
  const visibleMenu = MENU_ITEMS.filter((i) => i.key === 'dashboard' || !config.menu[i.key]?.hidden);

  async function save(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const [saved] = await Promise.all([
        apiFetch<{ config: AppConfig; message: string }>('/api/settings/app-config', { method: 'PUT', json: config }),
        apiFetch<{ message: string }>('/api/settings', { method: 'PUT', json: { companyInfo: company } }),
      ]);
      setConfig(saved.config);
      toast(saved.message, 'success');
      router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save app configuration.'); } finally { setBusy(false); }
  }

  async function reset() {
    setBusy(true); setError('');
    try {
      const res = await apiFetch<{ config: AppConfig; message: string }>('/api/settings/app-config', { method: 'DELETE' });
      setConfig(res.config); setResetOpen(false);
      toast(res.message, 'success');
      router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not reset configuration.'); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={save} className="space-y-5">
      {error ? <Alert variant="error">{error}</Alert> : null}
      <Alert variant="info" title="Where these values come from">
        Defaults come from the server <span className="font-mono text-xs">.env</span> and the property file <span className="font-mono text-xs">config/app.config.json</span> (sample: config/app.config.example.json). Values saved here are kept in the database and override both. Use Reset to go back to the file and .env values.
      </Alert>

      <Card>
        <CardHeader><CardTitle>Company details</CardTitle><CardDescription>Legal name, address, GSTIN, phone and email. Used on printouts, invoices, labels and the login page.</CardDescription></CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Registered company name" htmlFor="cfg-co-name"><Input id="cfg-co-name" required value={company.name} onChange={(e) => setCompany({ ...company, name: e.target.value })} /></Field>
            <Field label="GSTIN" htmlFor="cfg-co-gstin"><Input id="cfg-co-gstin" value={company.gstin} onChange={(e) => setCompany({ ...company, gstin: e.target.value.toUpperCase() })} className="font-mono" /></Field>
            <Field label="Registered address" htmlFor="cfg-co-address" className="sm:col-span-2"><Textarea id="cfg-co-address" rows={2} value={company.address} onChange={(e) => setCompany({ ...company, address: e.target.value })} /></Field>
            <Field label="Phone" htmlFor="cfg-co-phone"><Input id="cfg-co-phone" value={company.phone} onChange={(e) => setCompany({ ...company, phone: e.target.value })} /></Field>
            <Field label="Email" htmlFor="cfg-co-email"><Input id="cfg-co-email" type="email" value={company.email} onChange={(e) => setCompany({ ...company, email: e.target.value })} /></Field>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Branding & display</CardTitle><CardDescription>App name, logo text, login heading and notice banner.</CardDescription></CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Application name" htmlFor="cfg-app-name" hint="Shown in the browser tab title and login page."><Input id="cfg-app-name" required maxLength={80} value={config.appName} onChange={(e) => setText('appName', e.target.value)} /></Field>
            <Field label="Brand word" htmlFor="cfg-brand-word" hint="Logo text in the sidebar and login page."><Input id="cfg-brand-word" required maxLength={24} value={config.brandWord} onChange={(e) => setText('brandWord', e.target.value)} /></Field>
            <Field label="Logo initials" htmlFor="cfg-brand-initials" hint="1 to 3 letters in the logo box."><Input id="cfg-brand-initials" required maxLength={3} value={config.brandInitials} onChange={(e) => setText('brandInitials', e.target.value.toUpperCase())} className="font-mono uppercase" /></Field>
            <Field label="Brand tagline" htmlFor="cfg-brand-tagline" hint="Small text under the logo word. Leave empty to hide."><Input id="cfg-brand-tagline" maxLength={40} value={config.brandTagline} onChange={(e) => setText('brandTagline', e.target.value)} /></Field>
            <Field label="Sidebar footer note" htmlFor="cfg-footer" className="sm:col-span-2" hint="Leave empty to show the registered company name."><Input id="cfg-footer" maxLength={120} value={config.footerNote} onChange={(e) => setText('footerNote', e.target.value)} /></Field>
            <Field label="Login heading" htmlFor="cfg-login-title" className="sm:col-span-2"><Input id="cfg-login-title" required maxLength={160} value={config.loginTitle} onChange={(e) => setText('loginTitle', e.target.value)} /></Field>
            <Field label="Login sub-text" htmlFor="cfg-login-sub" className="sm:col-span-2"><Textarea id="cfg-login-sub" rows={2} maxLength={400} value={config.loginSubtitle} onChange={(e) => setText('loginSubtitle', e.target.value)} /></Field>
            <Field label="Notice banner" htmlFor="cfg-announcement" className="sm:col-span-2" hint="Optional message shown on the dashboard for all users. Leave empty for no banner."><Textarea id="cfg-announcement" rows={2} maxLength={300} value={config.announcement} onChange={(e) => setText('announcement', e.target.value)} /></Field>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Menu</CardTitle><CardDescription>Rename, hide, show or reorder menu items. Lower order numbers show first inside a group. The dashboard is always visible. Role permissions still apply.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {MENU_GROUPS.map((g) => (
              <Field key={g.key} label={`${g.label} group name`} htmlFor={`cfg-group-${g.key}`}>
                <Input id={`cfg-group-${g.key}`} maxLength={30} value={config.groupLabels[g.key] ?? ''} placeholder={g.label} onChange={(e) => setGroupLabel(g.key, e.target.value)} />
              </Field>
            ))}
          </div>
          <div className="overflow-x-auto rounded-xl border border-neutral-200">
            <table className="data-table">
              <thead><tr><th>Menu item</th><th>Group</th><th>Show</th><th>Custom label</th><th>Order</th></tr></thead>
              <tbody>
                {MENU_ITEMS.map((item) => {
                  const entry = config.menu[item.key] ?? {};
                  const groupLabel = MENU_GROUPS.find((g) => g.key === item.group)?.label ?? item.group;
                  return (
                    <tr key={item.key}>
                      <td><p className="text-sm font-semibold">{item.label}</p><p className="font-mono text-[10px] text-neutral-500">{item.href}{item.adminOnly ? ' · admin only' : item.permission ? ` · ${item.permission}` : ''}</p></td>
                      <td className="text-xs text-neutral-600">{groupLabel}</td>
                      <td><Checkbox checked={item.key === 'dashboard' ? true : !entry.hidden} disabled={item.key === 'dashboard'} onChange={(e) => setMenu(item.key, { hidden: !e.target.checked })} aria-label={`Show ${item.label}`} /></td>
                      <td><Input value={entry.label ?? ''} maxLength={40} placeholder={item.label} onChange={(e) => setMenu(item.key, { label: e.target.value })} className="h-8 min-w-[170px] text-xs" aria-label={`Custom label for ${item.label}`} /></td>
                      <td><Input type="number" min={0} max={999} value={entry.order ?? ''} placeholder={String(MENU_ITEMS.findIndex((i) => i.key === item.key))} onChange={(e) => setMenu(item.key, { order: e.target.value })} className="h-8 w-[74px] text-xs" aria-label={`Order for ${item.label}`} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Options</CardTitle><CardDescription>Start page, quick scan button, backup upload default and company file size limit.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Start page after sign in" htmlFor="cfg-landing" hint="The home link and sign-in go to this page. Hidden items cannot be chosen.">
              <Select id="cfg-landing" value={config.options.landingPath} onChange={(e) => setOption('landingPath', e.target.value)}>
                {visibleMenu.map((i) => <option key={i.key} value={i.href}>{i.label} ({i.href})</option>)}
              </Select>
            </Field>
            <Field label="Company document size limit (MB)" htmlFor="cfg-doc-mb" hint="Maximum size for one uploaded company document. 1 to 50 MB.">
              <Input id="cfg-doc-mb" type="number" min={1} max={50} required value={config.options.documentsMaxMb} onChange={(e) => setOption('documentsMaxMb', Math.min(50, Math.max(1, Number(e.target.value) || 10)))} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium text-neutral-700"><Checkbox checked={config.options.showScanButton} onChange={(e) => setOption('showScanButton', e.target.checked)} /> Show the Scan Barcode button in the top bar</label>
          <label className="flex items-center gap-2 text-sm font-medium text-neutral-700"><Checkbox checked={config.options.backupAutoUpload} onChange={(e) => setOption('backupAutoUpload', e.target.checked)} /> Tick “Upload to OneDrive” by default when creating a backup</label>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="secondary" loading={busy && resetOpen} onClick={() => setResetOpen(true)}><RotateCcw /> Reset to file/defaults</Button>
        <Button type="submit" loading={busy && !resetOpen}><Save /> Save configuration</Button>
      </div>

      <Dialog open={resetOpen} onClose={() => { if (!busy) setResetOpen(false); }} title="Reset app configuration?" description="The saved database copy is removed. Branding, menu and options come from .env and config/app.config.json again." size="sm"
        footer={<><Button variant="secondary" disabled={busy} onClick={() => setResetOpen(false)}>Cancel</Button><Button variant="destructive" loading={busy} onClick={reset}><RotateCcw /> Reset configuration</Button></>}>
        <p className="text-sm text-neutral-700">Reset branding, menu and options? Company details, contacts, documents and business data are not changed.</p>
      </Dialog>
    </form>
  );
}

function UsersTab({ users, currentUserId }: { users: UserRow[]; currentUserId: string }) {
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

function SkuCompanyTab({ initial }: { initial: InitialData }) {
  const router = useRouter();
  const { toast } = useToast();
  const [sku, setSku] = React.useState<SkuSettings>(initial.skuRules);
  const [company, setCompany] = React.useState<CompanyInfo>(initial.companyInfo);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const sampleParts = [sku.prefix, sku.categoryCodes[initial.categories[0]?.name ?? 'Flats'] ?? 'FL', '101', sku.colourCodes[initial.colours[0]?.name ?? 'Black'] ?? 'BLK', '5'.padStart(sku.sizePad, '0')];
  const sample = sampleParts.join(sku.separator || '-');

  async function save(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/settings', { method: 'PUT', json: { skuRules: sku, companyInfo: company } });
      toast(res.message, 'success'); router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save settings.'); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={save} className="space-y-5">
      {error ? <Alert variant="error">{error}</Alert> : null}
      <Card>
        <CardHeader><CardTitle>Automatic SKU generator</CardTitle><CardDescription>Default structure: {'PREFIX{CATEGORY}{DESIGN}{COLOUR}{SIZE}.'} Existing SKUs are never changed when rules change; new SKUs use the saved rules.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Prefix" htmlFor="sku-prefix"><Input id="sku-prefix" required maxLength={6} value={sku.prefix} onChange={(e) => setSku({ ...sku, prefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} className="font-mono uppercase" /></Field>
            <Field label="Separator" htmlFor="sku-sep"><Select id="sku-sep" value={sku.separator} onChange={(e) => setSku({ ...sku, separator: e.target.value })}><option value="-">Dash ( - )</option><option value="_">Underscore ( _ )</option><option value=".">Dot ( . )</option></Select></Field>
            <Field label="Size digits" htmlFor="sku-pad" hint="UK 5 becomes 05 with 2 digits."><Input id="sku-pad" type="number" min={1} max={4} required value={sku.sizePad} onChange={(e) => setSku({ ...sku, sizePad: Math.min(4, Math.max(1, Number(e.target.value) || 2)) })} /></Field>
            <div><p className="field-label">Example SKU</p><div className="flex h-10 items-center rounded-lg border border-neutral-200 bg-neutral-50 px-3 font-mono text-xs font-bold">{sample}</div></div>
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <div>
              <p className="field-label">Category codes</p>
              <div className="overflow-hidden rounded-xl border border-neutral-200">
                <table className="data-table"><thead><tr><th>Category</th><th>Code</th></tr></thead><tbody>{initial.categories.map((c) => <tr key={c.id}><td>{c.name}</td><td><Input value={sku.categoryCodes[c.name] ?? c.code} maxLength={8} onChange={(e) => setSku({ ...sku, categoryCodes: { ...sku.categoryCodes, [c.name]: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') } })} className="h-8 w-[100px] font-mono text-xs uppercase" aria-label={`Category code for ${c.name}`} /></td></tr>)}</tbody></table>
              </div>
            </div>
            <div>
              <p className="field-label">Colour codes</p>
              <div className="max-h-[292px] overflow-y-auto rounded-xl border border-neutral-200">
                <table className="data-table"><thead className="sticky top-0"><tr><th>Colour</th><th>Code</th></tr></thead><tbody>{initial.colours.map((c) => <tr key={c.id}><td>{c.name}</td><td><Input value={sku.colourCodes[c.name] ?? c.code} maxLength={8} onChange={(e) => setSku({ ...sku, colourCodes: { ...sku.colourCodes, [c.name]: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') } })} className="h-8 w-[100px] font-mono text-xs uppercase" aria-label={`Colour code for ${c.name}`} /></td></tr>)}</tbody></table>
              </div>
            </div>
          </div>
          <p className="text-xs text-neutral-500">Codes can use 1 to 8 letters or digits. Design code is uppercased and cleaned of spaces. Size uses the number in the size label, padded to the selected digits.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Company details</CardTitle><CardDescription>Shown on printable reports and used as the sender name on generated courier labels.</CardDescription></CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Registered company name" htmlFor="co-name"><Input id="co-name" required value={company.name} onChange={(e) => setCompany({ ...company, name: e.target.value })} /></Field>
            <Field label="GSTIN" htmlFor="co-gstin"><Input id="co-gstin" value={company.gstin} onChange={(e) => setCompany({ ...company, gstin: e.target.value.toUpperCase() })} className="font-mono" /></Field>
            <Field label="Regd. address" htmlFor="co-address" className="sm:col-span-2"><Textarea id="co-address" rows={2} value={company.address} onChange={(e) => setCompany({ ...company, address: e.target.value })} /></Field>
            <Field label="Phone" htmlFor="co-phone"><Input id="co-phone" value={company.phone} onChange={(e) => setCompany({ ...company, phone: e.target.value })} /></Field>
            <Field label="Email" htmlFor="co-email"><Input id="co-email" type="email" value={company.email} onChange={(e) => setCompany({ ...company, email: e.target.value })} /></Field>
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end"><Button type="submit" loading={busy}><Save /> Save settings</Button></div>
    </form>
  );
}

function IntegrationsTab({ initial, website, availableAdapters, flipkartRecent }: { initial: IntegrationRow[]; website: { webhookPath: string; secretConfigured: boolean }; availableAdapters: string[]; flipkartRecent: FlipkartLog[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [items, setItems] = React.useState(initial);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [syncBusy, setSyncBusy] = React.useState(false);
  const [syncResult, setSyncResult] = React.useState<{ fetched: number; created: number; existing: number; failed: number; createdOrders: { orderNumber: string; externalOrderId: string }[]; errors: { externalOrderId: string; message: string }[] } | null>(null);

  async function syncFlipkart() {
    setSyncBusy(true); setSyncResult(null);
    try {
      const res = await apiFetch<{ fetched: number; created: number; existing: number; failed: number; createdOrders: { orderNumber: string; externalOrderId: string }[]; errors: { externalOrderId: string; message: string }[] }>('/api/integrations/flipkart/sync', { method: 'POST', json: {} });
      setSyncResult(res);
      toast(res.created ? `${res.created} new Flipkart order(s) added.` : 'Flipkart sync finished. No new orders.', (res.failed && !res.created) ? 'error' : 'success');
      router.refresh();
    } catch (err) { toast(err instanceof Error ? err.message : 'Could not sync Flipkart orders.', 'error'); }
    finally { setSyncBusy(false); }
  }

  async function toggle(item: IntegrationRow) {
    setBusyId(item.id);
    try {
      const res = await apiFetch<{ integration: { isEnabled: boolean }; message: string }>(`/api/integrations/${item.id}`, { method: 'PUT', json: { isEnabled: !item.isEnabled } });
      setItems((prev) => prev.map((x) => x.id === item.id ? { ...x, isEnabled: res.integration.isEnabled } : x));
      toast(res.message, 'success'); router.refresh();
    } catch (err) { toast(err instanceof Error ? err.message : 'Could not update integration.', 'error'); } finally { setBusyId(null); }
  }

  return (
    <div className="space-y-4">
      <Alert variant="info" title="No fake integrations">
        An integration can be enabled only when its authentication is really configured. Marketplace orders without API access are imported with the Orders → Import CSV / Excel tool. Courier labels are uploaded as PDFs or generated from real AWBs. Website orders can use the signed webhook below.
      </Alert>
      <Card>
        <CardHeader><CardTitle>Website order webhook</CardTitle><CardDescription>Secure intake endpoint for Zivbelle website orders.</CardDescription></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p><span className="text-neutral-500">Endpoint:</span> <span className="font-mono text-xs font-semibold">POST {website.webhookPath}</span></p>
          <p><span className="text-neutral-500">Authentication header:</span> <span className="font-mono text-xs font-semibold">x-webhook-secret</span> — {website.secretConfigured ? <Badge variant="success">WEBSITE_WEBHOOK_SECRET is set</Badge> : <Badge variant="danger">WEBSITE_WEBHOOK_SECRET is missing</Badge>}</p>
          <p><span className="text-neutral-500">Idempotency header:</span> <span className="font-mono text-xs font-semibold">x-idempotency-key</span> — send the same key when retrying; a repeated key returns the existing order and never creates a duplicate.</p>
          <p className="text-xs leading-relaxed text-neutral-500">The payload format is documented in docs/API.md. The integration also needs the “Zivbelle Website Order Webhook” switch below to be enabled.</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Integration switches</CardTitle><CardDescription>Enable only integrations whose credentials and access are verified.</CardDescription></CardHeader>
        <CardContent className="space-y-2.5">
          {items.map((item) => (
            <div key={item.id} className="flex flex-col gap-3 rounded-xl border border-neutral-200 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold">{item.name}</p><Badge variant={item.isEnabled ? 'success' : 'muted'}>{item.isEnabled ? 'Enabled' : 'Disabled'}</Badge><Badge variant="outline">{item.provider}</Badge></div>
                <p className="mt-1 text-xs leading-relaxed text-neutral-500">{item.statusNote}</p>
                {item.key === 'flipkart' && item.lastSyncAt ? <p className="mt-1 text-xs text-neutral-500">Last sync: {formatDate(item.lastSyncAt, true)}{item.lastSyncSummary ? ` — ${item.lastSyncSummary}` : ''}</p> : null}
                {item.key === 'flipkart' && !item.liveSyncConfigured ? <p className="mt-1 text-xs font-semibold text-amber-700">Sync health: not configured. CSV import and manual entry work.</p> : null}
                {item.key === 'flipkart' && flipkartRecent.length > 0 ? (
                  <ul className="mt-1.5 space-y-0.5 text-[11px] text-neutral-500">{flipkartRecent.slice(0, 4).map((l) => <li key={l.id}><span className="font-mono">{l.action}</span> · {formatDate(l.createdAt, true)}</li>)}</ul>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {item.key === 'flipkart' ? <Button size="sm" variant="default" loading={syncBusy} disabled={!item.liveSyncConfigured || !item.isEnabled || syncBusy} onClick={syncFlipkart} title={!item.liveSyncConfigured ? 'Set FLIPKART_APP_ID and FLIPKART_APP_SECRET in the server .env first.' : 'Pull new Flipkart orders into this system.'}>{syncBusy ? 'Syncing…' : 'Sync Flipkart orders'}</Button> : null}
                <Button size="sm" variant={item.isEnabled ? 'secondary' : 'default'} loading={busyId === item.id} disabled={(!item.canEnable && !item.isEnabled) || (item.key === 'website' && !website.secretConfigured && !item.isEnabled)} onClick={() => toggle(item)}>
                  {item.isEnabled ? 'Disable' : 'Enable'}
                </Button>
              </div>
            </div>
          ))}
          {syncResult ? (
            <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-sm">
              <p className="font-semibold">Flipkart sync result</p>
              <p className="mt-1 text-neutral-600">{syncResult.fetched} order(s) found on Flipkart: {syncResult.created} added, {syncResult.existing} already in system, {syncResult.failed} failed.</p>
              {syncResult.createdOrders.length ? <ul className="mt-2 list-disc pl-5 text-xs text-neutral-700">{syncResult.createdOrders.map((o) => <li key={o.orderNumber}>{o.orderNumber} · Flipkart {o.externalOrderId}</li>)}</ul> : null}
              {syncResult.errors.length ? <ul className="mt-2 list-disc pl-5 text-xs text-red-700">{syncResult.errors.map((e, i) => <li key={i}>{e.externalOrderId}: {e.message}</li>)}</ul> : null}
            </div>
          ) : null}
          <p className="pt-1 text-xs text-neutral-500">Registered shipping adapters: {availableAdapters.length ? availableAdapters.join(', ') : 'none (upload courier PDF or use generated 100 × 150 mm labels)'}.</p>
        </CardContent>
      </Card>
    </div>
  );
}

function BackupsTab({ backups, onedrive, notice, lastUpload: initialLastUpload, defaultAutoUpload }: { backups: string[]; onedrive: OnedriveStatus; notice: BackupNotice | null; lastUpload: LastUpload | null; defaultAutoUpload: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const [uploadName, setUploadName] = React.useState<string | null>(null);
  const [disconnecting, setDisconnecting] = React.useState(false);
  const [error, setError] = React.useState('');
  const [restoreText, setRestoreText] = React.useState<string | null>(null);
  const [restoreName, setRestoreName] = React.useState('');
  const [uploadToOneDrive, setUploadToOneDrive] = React.useState(defaultAutoUpload);
  const [lastUpload, setLastUpload] = React.useState<LastUpload | null>(initialLastUpload);

  async function create() {
    setBusy(true); setError('');
    try {
      const res = await apiFetch<{ fileName: string; rows: number; receiptFiles: number; oneDrive?: { uploaded: boolean; webUrl?: string | null; error?: string } | null }>('/api/backups', {
        method: 'POST', json: { uploadToOneDrive: onedrive.connected && uploadToOneDrive },
      });
      if (res.oneDrive?.uploaded) {
        setLastUpload({ fileName: res.fileName, webUrl: res.oneDrive.webUrl ?? null, at: new Date().toISOString() });
        toast(`Backup created and uploaded to OneDrive: ${res.rows} rows and ${res.receiptFiles} bill file(s).`, 'success');
      } else if (res.oneDrive && !res.oneDrive.uploaded) {
        toast(`Backup saved on this computer, but OneDrive upload failed: ${res.oneDrive.error ?? 'unknown error'}`, 'error');
      } else {
        toast(`Backup created: ${res.rows} rows and ${res.receiptFiles} bill file(s).`, 'success');
      }
      router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not create backup.'); } finally { setBusy(false); }
  }

  async function uploadExisting(name: string) {
    setUploadName(name); setError('');
    try {
      const res = await apiFetch<{ oneDrive: { fileName: string; webUrl: string | null } }>(`/api/backups/${encodeURIComponent(name)}/upload`, { method: 'POST', json: {} });
      setLastUpload({ fileName: res.oneDrive.fileName, webUrl: res.oneDrive.webUrl, at: new Date().toISOString() });
      toast(`${name} uploaded to OneDrive.`, 'success');
      router.refresh();
    } catch (err) { toast(err instanceof Error ? err.message : 'Could not upload to OneDrive.', 'error'); } finally { setUploadName(null); }
  }

  async function disconnect() {
    setDisconnecting(true); setError('');
    try {
      const res = await apiFetch<{ message: string }>('/api/onedrive/disconnect', { method: 'POST', json: {} });
      toast(res.message, 'success');
      router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not disconnect OneDrive.'); } finally { setDisconnecting(false); }
  }

  async function pickRestore(file: File | undefined) {
    if (!file) return;
    setError('');
    try { setRestoreText(await file.text()); setRestoreName(file.name); }
    catch { setError('Could not read the backup file.'); }
  }

  async function restore() {
    if (!restoreText) return;
    setBusy(true); setError('');
    try {
      const res = await apiFetch<{ rows: number; receiptFiles: number }>('/api/backups/restore', { method: 'POST', json: { content: restoreText } });
      toast(`Backup restored: ${res.rows} rows and ${res.receiptFiles} bill file(s). Sign in may be needed again if your user was not in the backup.`, 'success');
      setRestoreText(null); setRestoreName('');
      router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not restore backup.'); } finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      <Alert variant="info" title="Keep a copy outside this computer">A backup is one JSON file with all database rows and bill files. Download it, or connect OneDrive above to copy new backups to the cloud automatically. Restore replaces all current data, so create a fresh backup first.</Alert>
      {notice ? <Alert variant={notice.kind === 'success' ? 'success' : 'error'}>{notice.text}</Alert> : null}
      {error ? <Alert variant="error">{error}</Alert> : null}
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><Cloud className="h-5 w-5" /></div>
            <div>
              <CardTitle>OneDrive backup upload</CardTitle>
              <CardDescription>Copy backup files to OneDrive folder "{onedrive.folder}", so a copy stays safe outside this computer.</CardDescription>
            </div>
          </div>
          {onedrive.connected ? <Badge variant="success">Connected</Badge> : onedrive.configured ? <Badge variant="muted">Not connected</Badge> : <Badge variant="warning">Setup needed</Badge>}
        </CardHeader>
        <CardContent className="space-y-4">
          {!onedrive.configured ? (
            <>
              <Alert variant="warning" title="Add Microsoft app details to .env to turn on OneDrive">
                Missing: <span className="font-mono text-xs font-semibold">{onedrive.missing.join(', ')}</span>. Then restart the server and connect your Microsoft account here.
              </Alert>
              <ol className="list-decimal space-y-1.5 pl-5 text-sm text-neutral-700">
                <li>In the Azure portal (portal.azure.com), open Microsoft Entra ID → App registrations → New registration.</li>
                <li>Add a Web redirect URI: <span className="break-all font-mono text-xs font-semibold">{onedrive.redirectUri}</span></li>
                <li>Open Certificates &amp; secrets → New client secret, then copy the secret value.</li>
                <li>Open API permissions → Microsoft Graph → Delegated permissions, and add Files.ReadWrite, User.Read and offline_access.</li>
                <li>Put ONEDRIVE_CLIENT_ID, ONEDRIVE_CLIENT_SECRET and ONEDRIVE_TENANT_ID (use "common" for work and personal accounts) in the server .env. ONEDRIVE_REDIRECT_URI must equal the redirect URI above. Restart the server.</li>
              </ol>
              <Button disabled><CloudUpload /> Connect OneDrive</Button>
            </>
          ) : !onedrive.connected ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm text-neutral-600">
                <p>Sign in with the Microsoft account that owns the OneDrive folder. The app asks for file access only.</p>
                <p className="mt-1 text-xs text-neutral-500">Redirect URI used by this server: <span className="break-all font-mono">{onedrive.redirectUri}</span></p>
              </div>
              <a href="/api/onedrive/connect" className={buttonVariants({ size: 'sm' })}><CloudUpload /> Connect OneDrive</a>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-sm">
                  <p className="font-semibold text-ink">{onedrive.accountName || 'Microsoft account'}{onedrive.accountEmail ? <span className="font-normal text-neutral-500"> · {onedrive.accountEmail}</span> : null}</p>
                  <p className="mt-0.5 text-xs text-neutral-500">Folder: <span className="font-semibold text-neutral-700">{onedrive.folder}</span>{onedrive.connectedAt ? ` · Connected ${formatDate(onedrive.connectedAt, true)}` : ''}</p>
                  {onedrive.viaEnvToken ? <p className="mt-1 text-xs text-amber-700">Connected with ONEDRIVE_REFRESH_TOKEN from .env.</p> : null}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <a href="/api/onedrive/connect" className={buttonVariants({ variant: 'secondary', size: 'sm' })}><CloudUpload /> Reconnect</a>
                  <Button size="sm" variant="secondary" loading={disconnecting} onClick={disconnect}><Unplug /> Disconnect</Button>
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm font-medium text-neutral-700">
                <Checkbox checked={uploadToOneDrive} onChange={(e) => setUploadToOneDrive(e.target.checked)} /> Upload to OneDrive after creating each backup
              </label>
              {lastUpload ? (
                <p className="text-xs text-neutral-600">Last upload: <span className="font-mono">{lastUpload.fileName}</span> · {formatDate(lastUpload.at, true)}{' '}
                  {lastUpload.webUrl ? <a href={lastUpload.webUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-ink underline underline-offset-2">Open in OneDrive <ExternalLink className="h-3 w-3" /></a> : null}
                </p>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3">
          <div><CardTitle>Backups</CardTitle><CardDescription>Saved on this computer in storage/backups. A daily backup can also be run with the command: npm run db:backup</CardDescription></div>
          <Button loading={busy && !restoreText} onClick={create}><Archive /> Create backup now</Button>
        </CardHeader>
        <CardContent>
          {backups.length === 0 ? <EmptyState icon={Archive} title="No backups yet" description="Create the first backup now." /> : (
            <ul className="divide-y divide-neutral-100 rounded-xl border border-neutral-200">
              {backups.map((name) => (
                <li key={name} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                  <span className="font-mono text-xs">{name}</span>
                  <div className="flex flex-wrap items-center gap-3">
                    {onedrive.connected ? <Button size="sm" variant="ghost" loading={uploadName === name} disabled={Boolean(uploadName)} onClick={() => uploadExisting(name)}><CloudUpload /> Upload to OneDrive</Button> : null}
                    <a href={`/api/backups/${name}`} className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink underline underline-offset-2"><Download className="h-3.5 w-3.5" /> Download</a>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Restore from a backup file</CardTitle><CardDescription>Choose a backup JSON file. You will be asked to confirm before any data changes.</CardDescription></CardHeader>
        <CardContent>
          <input type="file" accept=".json,application/json" onChange={(e) => { void pickRestore(e.target.files?.[0]); e.target.value = ''; }} className="block w-full rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-3 py-3 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-ink file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white" />
        </CardContent>
      </Card>
      {restoreText ? (
        <Dialog open onClose={() => { if (!busy) { setRestoreText(null); setRestoreName(''); } }} title="Restore this backup?" size="sm" footer={<><Button variant="secondary" disabled={busy} onClick={() => { setRestoreText(null); setRestoreName(''); }}>Cancel</Button><Button variant="destructive" loading={busy} onClick={restore}>Restore and replace all data</Button></>}>
          <p className="text-sm text-neutral-700">File: <span className="font-mono text-xs">{restoreName}</span></p>
          <p className="mt-2 text-sm text-red-700">All current products, orders, stock, accounts and bill files will be replaced by this backup. This cannot be undone unless you have a newer backup.</p>
        </Dialog>
      ) : null}
    </div>
  );
}

function ActivityTab({ logs }: { logs: LogRow[] }) {
  return (
    <Card>
      <CardHeader><CardTitle>Recent activity</CardTitle><CardDescription>Last 40 important actions. Use Reports → User activity report for the full searchable audit trail and exports.</CardDescription></CardHeader>
      <CardContent>
        {logs.length === 0 ? <EmptyState icon={Activity} title="No activity yet" /> : (
          <div className="overflow-x-auto rounded-xl border border-neutral-200">
            <table className="data-table">
              <thead><tr><th>Time</th><th>User</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="whitespace-nowrap text-xs">{formatDate(l.createdAt, true)}</td>
                    <td className="text-sm">{l.user ? <><span className="font-semibold">{l.user.name}</span><br /><span className="text-xs text-neutral-500">{l.user.email}</span></> : <span className="text-neutral-500">System / Public</span>}</td>
                    <td><span className="font-mono text-xs font-semibold">{l.action}</span></td>
                    <td className="text-xs">{l.entityType}{l.entityId ? <span className="block max-w-[150px] truncate font-mono text-[10px] text-neutral-400">{l.entityId}</span> : null}</td>
                    <td className="max-w-[360px] truncate font-mono text-[11px] text-neutral-600" title={l.details ? JSON.stringify(l.details) : ''}>{l.details ? JSON.stringify(l.details) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
