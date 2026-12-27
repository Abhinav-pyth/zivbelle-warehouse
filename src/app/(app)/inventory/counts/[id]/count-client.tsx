'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CheckCircle2, ClipboardList, ScanLine, Search, Send, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { cn } from '@/lib/utils';

interface CountItem {
  id: string; variantId: string; systemQty: number; countedQty: number | null; scannedCount: number;
  variant: { id: string; sku: string; product: { name: string }; colour: { name: string }; size: { label: string } };
}
interface CountData {
  id: string; countNumber: string; status: string; notes: string | null; submittedAt: string | null; approvedAt: string | null; createdAt: string;
  warehouse: { name: string; code: string }; createdBy: { name: string }; approvedBy: { name: string } | null; items: CountItem[];
}

export function StockCountClient({ initial, canApprove, canCount }: { initial: CountData; canApprove: boolean; canCount: boolean }) {
  const { toast } = useToast();
  const router = useRouter();
  const [count, setCount] = React.useState<CountData>(initial);
  const [drafts, setDrafts] = React.useState<Record<string, string>>({});
  const [filter, setFilter] = React.useState<'all' | 'pending' | 'diff'>('all');
  const [search, setSearch] = React.useState('');
  const [scan, setScan] = React.useState('');
  const [scanBusy, setScanBusy] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [lastMessage, setLastMessage] = React.useState('');
  const scanRef = React.useRef<HTMLInputElement>(null);
  const lastScan = React.useRef<{ code: string; at: number } | null>(null);

  const isDraft = count.status === 'DRAFT';
  const editable = isDraft && canCount;
  const items = count.items;
  const counted = items.filter((i) => i.countedQty !== null).length;
  const pending = items.length - counted;
  const diffs = items.filter((i) => i.countedQty !== null && i.countedQty !== i.systemQty);
  const net = diffs.reduce((s, i) => s + ((i.countedQty ?? 0) - i.systemQty), 0);

  const refresh = React.useCallback(async () => {
    const res = await apiFetch<{ count: CountData }>(`/api/inventory/stock-count/${count.id}`);
    setCount(res.count);
    setDrafts({});
  }, [count.id]);

  React.useEffect(() => {
    if (isDraft && editable) scanRef.current?.focus();
  }, [isDraft, editable]);

  const visible = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => {
      if (filter === 'pending' && i.countedQty !== null) return false;
      if (filter === 'diff' && (i.countedQty === null || i.countedQty === i.systemQty)) return false;
      if (q && ![i.variant.sku, i.variant.product.name, i.variant.colour.name, i.variant.size.label].some((x) => x.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [items, filter, search]);

  async function runScan(e: React.FormEvent) {
    e.preventDefault();
    const code = scan.trim(); if (!code || scanBusy) return;
    const now = Date.now();
    if (lastScan.current && lastScan.current.code === code && now - lastScan.current.at < 900) { setScan(''); return; }
    lastScan.current = { code, at: now };
    setScanBusy(true); setScan('');
    try {
      const res = await apiFetch<{ message: string }>(`/api/inventory/stock-count/${count.id}/scan`, { method: 'POST', json: { sku: code, quantity: 1 } });
      setLastMessage(res.message);
      await refresh();
    } catch (err) {
      setLastMessage('');
      toast(err instanceof Error ? err.message : 'Scan failed.', 'error');
    } finally { setScanBusy(false); scanRef.current?.focus(); }
  }

  async function saveItem(item: CountItem, value: string) {
    const trimmed = value.trim();
    const qty = trimmed === '' ? null : Number(trimmed);
    if (qty !== null && (!Number.isInteger(qty) || qty < 0)) { toast('Counted quantity must be a whole number, zero or more.', 'error'); return; }
    if (qty === item.countedQty) return;
    try {
      await apiFetch(`/api/inventory/stock-count/${count.id}`, { method: 'PATCH', json: { variantId: item.variantId, countedQty: qty } });
      setCount((prev) => ({ ...prev, items: prev.items.map((i) => (i.variantId === item.variantId ? { ...i, countedQty: qty } : i)) }));
      setDrafts((prev) => { const next = { ...prev }; delete next[item.variantId]; return next; });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save counted quantity.', 'error');
    }
  }

  async function zeroUncounted() {
    if (pending === 0) return;
    setBusy('zero');
    try {
      const targets = items.filter((i) => i.countedQty === null);
      for (const item of targets) {
        await apiFetch(`/api/inventory/stock-count/${count.id}`, { method: 'PATCH', json: { variantId: item.variantId, countedQty: 0 } });
      }
      await refresh();
      toast(`${targets.length} uncounted SKU(s) set to 0. Review them before submitting.`, 'success');
    } catch (err) { toast(err instanceof Error ? err.message : 'Could not update uncounted SKUs.', 'error'); } finally { setBusy(null); }
  }

  async function submitCount() {
    setBusy('submit');
    try {
      const res = await apiFetch<{ count: CountData; message: string }>(`/api/inventory/stock-count/${count.id}/submit`, { method: 'POST' });
      setCount(res.count); toast(res.message, 'success');
    } catch (err) { toast(err instanceof Error ? err.message : 'Could not submit count.', 'error'); } finally { setBusy(null); }
  }

  async function deleteCount() {
    setBusy('delete');
    try {
      const res = await apiFetch<{ message: string }>(`/api/inventory/stock-count/${count.id}`, { method: 'DELETE' });
      setDeleteOpen(false);
      toast(res.message, 'success');
      router.push('/inventory');
      router.refresh();
    } catch (err) { toast(err instanceof Error ? err.message : 'Could not delete draft count.', 'error'); } finally { setBusy(null); }
  }

  async function approveCount() {
    setBusy('approve');
    try {
      const res = await apiFetch<{ count: CountData; message: string }>(`/api/inventory/stock-count/${count.id}/approve`, { method: 'POST' });
      setCount(res.count); setConfirmOpen(false); toast(res.message, 'success');
    } catch (err) { toast(err instanceof Error ? err.message : 'Could not approve count.', 'error'); } finally { setBusy(null); }
  }

  return (
    <div>
      <Link href="/inventory" className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-neutral-600 hover:text-ink"><ArrowLeft className="h-4 w-4" /> Back to inventory</Link>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-mono text-2xl font-bold tracking-tight text-ink">{count.countNumber}</h1>
            <Badge variant={statusVariant(count.status)}>{count.status}</Badge>
          </div>
          <p className="mt-1 text-sm text-neutral-500">{count.warehouse.name} · Created by {count.createdBy.name} · {count.items.length} SKUs{count.notes ? ` · ${count.notes}` : ''}</p>
        </div>
        {isDraft && editable ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={zeroUncounted} loading={busy === 'zero'} disabled={Boolean(busy) || pending === 0}>Set uncounted to 0 ({pending})</Button>
            <Button onClick={submitCount} loading={busy === 'submit'} disabled={Boolean(busy) || pending > 0} title={pending > 0 ? 'Count every SKU first' : 'Submit for administrator approval'}><Send /> Submit for approval</Button>
            <Button variant="destructive" onClick={() => setDeleteOpen(true)} disabled={Boolean(busy)}><Trash2 /> Delete draft</Button>
          </div>
        ) : null}
        {count.status === 'SUBMITTED' && canApprove ? (
          <Button onClick={() => setConfirmOpen(true)} disabled={Boolean(busy)}><CheckCircle2 /> Approve &amp; post adjustments</Button>
        ) : null}
      </div>

      {count.status === 'SUBMITTED' ? <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">This count is submitted and locked. {canApprove ? 'Review the discrepancies below and approve to post adjustment movements to the stock ledger.' : 'An administrator must approve it before stock is adjusted.'}</div> : null}
      {count.status === 'APPROVED' ? <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">Count approved by {count.approvedBy?.name ?? 'administrator'} on {count.approvedAt ? new Date(count.approvedAt).toLocaleString('en-IN') : '—'}. Discrepancy adjustment movements are in the stock ledger.</div> : null}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-xl border border-neutral-200 bg-white p-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Total SKUs</p><p className="mt-1 text-2xl font-bold tabular-nums">{items.length}</p></div>
        <div className="rounded-xl border border-neutral-200 bg-white p-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Counted</p><p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">{counted}</p></div>
        <div className="rounded-xl border border-neutral-200 bg-white p-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Pending</p><p className="mt-1 text-2xl font-bold tabular-nums text-amber-700">{pending}</p></div>
        <div className="rounded-xl border border-neutral-200 bg-white p-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Discrepancies</p><p className="mt-1 text-2xl font-bold tabular-nums text-red-700">{diffs.length}</p></div>
        <div className="rounded-xl border border-neutral-200 bg-white p-4"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Net unit change</p><p className="mt-1 text-2xl font-bold tabular-nums">{net > 0 ? `+${net}` : net}{count.status === 'APPROVED' ? '' : ' (proposed)'}</p></div>
      </div>

      {isDraft && editable ? (
        <Card className="mb-4 border-ink/20">
          <CardContent className="px-4 py-4">
            <form onSubmit={runScan} className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <ScanLine className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-neutral-500" />
                <Input ref={scanRef} value={scan} onChange={(e) => setScan(e.target.value)} placeholder="Scan SKU or barcode to add 1 to the counted quantity" className="h-12 pl-11 font-mono text-sm font-semibold uppercase placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:normal-case" autoComplete="off" disabled={scanBusy} />
              </div>
              <Button type="submit" size="lg" className="h-12" loading={scanBusy}><ScanLine /> Add count</Button>
            </form>
            <p className="mt-2 text-xs text-neutral-500">{lastMessage ? <span className="font-medium text-emerald-700">{lastMessage}</span> : 'Each scan adds 1 to that SKU’s counted quantity. You can also type the counted quantity in the table below. Press Enter in a quantity box to save.'}</p>
          </CardContent>
        </Card>
      ) : null}

      <Card className="mb-4">
        <CardContent className="flex flex-col gap-2.5 px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search SKU, product, colour or size" className="pl-9" aria-label="Search count items" />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {([['all', `All (${items.length})`], ['pending', `Uncounted (${pending})`], ['diff', `Discrepancies (${diffs.length})`]] as const).map(([k, label]) => (
              <Button key={k} size="sm" variant={filter === k ? 'default' : 'secondary'} onClick={() => setFilter(k)}>{label}</Button>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="table-wrap">
        {visible.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-neutral-500"><ClipboardList className="mx-auto mb-2 h-7 w-7 text-neutral-300" />No SKUs match this view.</div>
        ) : (
          <table className="data-table">
            <thead><tr><th>SKU / Product</th><th>Colour / Size</th><th className="text-right">System qty</th><th className="text-right">Scans</th><th className="text-right">Counted qty</th><th className="text-right">Difference</th><th>Result</th></tr></thead>
            <tbody>
              {visible.map((item) => {
                const raw = drafts[item.variantId] ?? (item.countedQty === null ? '' : String(item.countedQty));
                const effective = raw === '' ? null : Number(raw);
                const diff = effective === null || !Number.isFinite(effective) ? null : effective - item.systemQty;
                return (
                  <tr key={item.id} className={cn(diff !== null && diff !== 0 && 'bg-red-50/40')}>
                    <td><p className="font-mono text-xs font-bold text-ink">{item.variant.sku}</p><p className="mt-0.5 text-sm text-neutral-700">{item.variant.product.name}</p></td>
                    <td className="whitespace-nowrap text-sm">{item.variant.colour.name}<br /><span className="text-xs text-neutral-500">{item.variant.size.label}</span></td>
                    <td className="text-right font-semibold tabular-nums">{item.systemQty}</td>
                    <td className="text-right tabular-nums text-neutral-500">{item.scannedCount}</td>
                    <td className="text-right">
                      {editable ? (
                        <Input
                          type="number" min={0} step={1} inputMode="numeric" value={raw} placeholder="—"
                          onChange={(e) => setDrafts((prev) => ({ ...prev, [item.variantId]: e.target.value }))}
                          onBlur={(e) => { if (drafts[item.variantId] !== undefined) void saveItem(item, e.target.value); }}
                          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                          className="ml-auto h-9 w-[92px] text-right font-semibold" aria-label={`Counted quantity for ${item.variant.sku}`}
                        />
                      ) : <span className="font-semibold tabular-nums">{item.countedQty ?? '—'}</span>}
                    </td>
                    <td className={cn('text-right font-semibold tabular-nums', diff === null ? 'text-neutral-400' : diff === 0 ? 'text-emerald-700' : diff > 0 ? 'text-amber-700' : 'text-red-700')}>{diff === null ? '—' : diff > 0 ? `+${diff}` : diff}</td>
                    <td>
                      {effective === null ? <Badge variant="muted">Not counted</Badge> : diff === 0 ? <Badge variant="success">Match</Badge> : diff !== null && diff > 0 ? <Badge variant="warning">Excess</Badge> : <Badge variant="danger">Shortage</Badge>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <Dialog open={deleteOpen} onClose={() => { if (!busy) setDeleteOpen(false); }} title="Delete draft stock count?" description="The draft count and all counted quantities are removed. Stock is not changed. This cannot be undone." size="sm"
        footer={<><Button variant="secondary" disabled={Boolean(busy)} onClick={() => setDeleteOpen(false)}>Cancel</Button><Button variant="destructive" loading={busy === 'delete'} onClick={deleteCount}><Trash2 /> Delete draft</Button></>}>
        <p className="text-sm text-neutral-700">Delete <strong>{count.countNumber}</strong> ({count.items.length} SKUs, {counted} counted)?</p>
      </Dialog>

      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Approve stock count and post adjustments?" description="This posts one stock-count adjustment movement per SKU with a discrepancy. The action cannot be undone." size="md"
        footer={<><Button variant="secondary" onClick={() => setConfirmOpen(false)}>Cancel</Button><Button loading={busy === 'approve'} onClick={approveCount}><CheckCircle2 /> Approve and post {diffs.length} adjustment{diffs.length === 1 ? '' : 's'}</Button></>}>
        <div className="space-y-3 text-sm text-neutral-700">
          <p><strong>{count.countNumber}</strong> has {diffs.length} discrepant SKU(s) with a net change of <strong>{net > 0 ? `+${net}` : net}</strong> units. {pending > 0 ? `${pending} SKU(s) were not counted.` : 'All SKUs were counted.'}</p>
          {diffs.length > 0 ? (
            <div className="max-h-56 overflow-y-auto rounded-lg border border-neutral-200">
              <table className="data-table"><thead><tr><th>SKU</th><th className="text-right">System</th><th className="text-right">Counted</th><th className="text-right">Change</th></tr></thead>
                <tbody>{diffs.map((i) => <tr key={i.id}><td className="font-mono text-xs">{i.variant.sku}</td><td className="text-right tabular-nums">{i.systemQty}</td><td className="text-right tabular-nums">{i.countedQty}</td><td className="text-right font-semibold tabular-nums">{(i.countedQty ?? 0) - i.systemQty > 0 ? '+' : ''}{(i.countedQty ?? 0) - i.systemQty}</td></tr>)}</tbody>
              </table>
            </div>
          ) : <p>No discrepancies exist, so approval closes the count without stock movements.</p>}
        </div>
      </Dialog>
    </div>
  );
}
