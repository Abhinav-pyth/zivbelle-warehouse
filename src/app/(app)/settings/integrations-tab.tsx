'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { formatDate } from '@/lib/utils';
import type { FlipkartLog, IntegrationRow } from './settings-types';

export function IntegrationsTab({ initial, website, availableAdapters, flipkartRecent, syncStatus }: { initial: IntegrationRow[]; website: { webhookPath: string; secretConfigured: boolean }; availableAdapters: string[]; flipkartRecent: FlipkartLog[]; syncStatus?: { key: string; name: string; channelCode: string; provider: string; configured: boolean; enabled: boolean; lastSyncAt: string | null; lastSyncSummary: string | null }[] }) {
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

  const enabledCount = items.filter((i) => i.isEnabled).length;
  const setupNeededCount = items.filter((i) => !i.canEnable).length;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card><CardContent className="p-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Enabled</p><p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">{enabledCount}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Available</p><p className="mt-1 text-2xl font-bold tabular-nums text-ink">{items.length - enabledCount}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Setup needed</p><p className="mt-1 text-2xl font-bold tabular-nums text-amber-700">{setupNeededCount}</p><p className="mt-0.5 text-[11px] text-neutral-500">Missing credentials or adapter</p></CardContent></Card>
      </div>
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
        <CardHeader><CardTitle>Sync status</CardTitle><CardDescription>Single view of marketplace sync state.</CardDescription></CardHeader>
        <CardContent className="space-y-2.5">
          {(syncStatus ?? []).map((s) => (
            <div key={s.key} className="flex flex-col gap-1 rounded-xl border border-neutral-200 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-semibold">{s.name} <Badge variant="outline">{s.provider}</Badge></p>
                <p className="mt-1 text-xs text-neutral-500">{s.configured ? 'Configured' : 'Not configured'} · {s.enabled ? 'Enabled' : 'Disabled'}</p>
                {s.lastSyncAt ? <p className="mt-1 text-xs text-neutral-500">Last sync: {formatDate(s.lastSyncAt, true)}{s.lastSyncSummary ? ` — ${s.lastSyncSummary}` : ''}</p> : <p className="mt-1 text-xs text-neutral-500">{s.lastSyncSummary}</p>}
              </div>
            </div>
          ))}
          {(!syncStatus || syncStatus.length === 0) ? <p className="text-xs text-neutral-500">No marketplace adapters registered.</p> : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Integration switches</CardTitle><CardDescription>Enable only integrations whose credentials and access are verified.</CardDescription></CardHeader>
        <CardContent className="space-y-2.5">
          {items.map((item) => (
            <div key={item.id} className="flex flex-col gap-3 rounded-xl border border-neutral-200 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold">{item.name}</p><Badge variant={item.isEnabled ? 'success' : 'muted'}>{item.isEnabled ? 'Enabled' : 'Disabled'}</Badge>{!item.canEnable ? <Badge variant="warning">Setup needed</Badge> : null}<Badge variant="outline">{item.provider}</Badge></div>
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
