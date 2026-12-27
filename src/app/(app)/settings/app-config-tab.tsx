'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { RotateCcw, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/form';
import { Alert } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { MENU_GROUPS, MENU_ITEMS, type AppConfig, type MenuKey } from '@/lib/app-config';
import type { CompanyInfo } from './settings-types';

export function AppConfigTab({ initialConfig, companyInfo }: { initialConfig: AppConfig; companyInfo: CompanyInfo }) {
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
        <CardHeader><CardTitle>Branding &amp; display</CardTitle><CardDescription>App name, logo text, login heading and notice banner.</CardDescription></CardHeader>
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
          <label className="flex items-center gap-2 text-sm font-medium text-neutral-700"><Checkbox checked={config.options.backupAutoUpload} onChange={(e) => setOption('backupAutoUpload', e.target.checked)} /> Tick “Upload to Google Drive” by default when creating a backup</label>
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
