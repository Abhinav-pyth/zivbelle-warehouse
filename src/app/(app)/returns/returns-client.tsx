'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2, Eye, Plus, RotateCcw, Search, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import { FilterBar, SearchInput } from '@/components/ui/filters';
import { useToast } from '@/components/ui/toast';
import { apiFetch, ClientApiError } from '@/lib/client';
import { cn, formatDate } from '@/lib/utils';
import { ProductQuickView, invalidateProductQuickView } from '@/components/product-quick-view';
import { scanTone } from '@/lib/scan-feedback';
import { useSortable } from '@/lib/use-sortable';
import { useSortHeader, useFilterHeader } from '@/components/ui/table-sort';
import { RETURN_REASON_CODES, returnReasonLabel } from '@/lib/returns';

interface ReturnItemRow { id: string; orderItemId: string; variantId: string; quantity: number; receivedQty: number; inspectedQty: number; restockedQty: number; condition: string | null; variant: { id: string; sku: string; product: { id: string; name: string }; colour: { name: string }; size: { label: string } }; orderItem: { skuSnapshot: string; variantLabelSnapshot: string; productNameSnapshot: string } }
interface ReturnRow {
  id: string; returnNumber: string; status: string; reason: string; reasonCode: string | null; reasonNote: string | null; inspectionNotes: string | null; createdAt: string; receivedAt: string | null; inspectedAt: string | null; restockedAt: string | null;
  order: { id: string; orderNumber: string; externalOrderId: string | null; status: string; courier: string | null; awbNumber: string | null; orderDate: string; channel: { name: string }; customer: { name: string; phone: string; city: string } };
  createdBy: { name: string }; receivedBy: { name: string } | null; inspectedBy: { name: string } | null; restockedBy: { name: string } | null; items: ReturnItemRow[];
}
interface Perms { create: boolean; receive: boolean; inspect: boolean; restock: boolean }
interface Filters { status: string; search: string }
const STATUSES = ['REQUESTED', 'RECEIVED', 'INSPECTED', 'RESTOCKED', 'DAMAGED', 'REJECTED'];
const FINAL = ['RESTOCKED', 'DAMAGED', 'REJECTED'];

export function ReturnsClient({ initial, perms }: { initial: { items: ReturnRow[]; filters: Filters }; perms: Perms }) {
  const router = useRouter();
  const [filters, setFilters] = React.useState(initial.filters);
  const [detailId, setDetailId] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<ReturnRow | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [colFilters, setColFilters] = React.useState<Record<string, string>>({});
  const { sortKey: retSortKey, sortDir: retSortDir, toggle: retToggle, sorted: sortedReturns } = useSortable(initial.items, 'returnNumber', 'desc');
  const displayReturns = sortedReturns.filter((r) => {
    const get = (k: string) => (colFilters[k] ?? '').trim().toLowerCase();
    if (get('ret') && !`${r.returnNumber} ${r.order.orderNumber}`.toLowerCase().includes(get('ret'))) return false;
    if (get('customer') && !`${r.order.customer.name} ${r.order.customer.phone} ${r.order.customer.city}`.toLowerCase().includes(get('customer'))) return false;
    if (get('items') && !r.items.map((i) => `${i.variant.sku} ${i.orderItem.skuSnapshot}`).join(' ').toLowerCase().includes(get('items'))) return false;
    if (get('reason') && !r.reason.toLowerCase().includes(get('reason'))) return false;
    if (get('status') && !r.status.toLowerCase().includes(get('status'))) return false;
    if (get('created') && !`${formatDate(r.createdAt, true)} ${r.createdBy.name}`.toLowerCase().includes(get('created'))) return false;
    return true;
  });

  function navigate(f: Filters = filters) {
    const params = new URLSearchParams();
    if (f.status) params.set('status', f.status);
    if (f.search) params.set('search', f.search);
    router.push(`/returns${params.toString() ? `?${params.toString()}` : ''}`);
  }

  function openReturn(ret: ReturnRow) { setDetailId(ret.id); setDetail(ret); }

  const SortTh = useSortHeader(retSortKey, retSortDir, retToggle);
  const FilterTh = useFilterHeader(colFilters, setColFilters);

  return (
    <div>
      <PageHeader title="Returns" description="RETURN REQUESTED → RECEIVED → INSPECTED → RESTOCKED / DAMAGED / REJECTED. Stock is never added back until inspection is complete and a manager or administrator approves it."
        actions={perms.create ? <Button onClick={() => setCreateOpen(true)}><Plus /> New return request</Button> : null} />

      <FilterBar onSubmit={(e) => { e.preventDefault(); navigate(); }}>
        <SearchInput value={filters.search} onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))} placeholder="Search return no, order no, customer name or phone" aria-label="Search returns" />
        <Select value={filters.status} onChange={(e) => { const f = { ...filters, status: e.target.value }; setFilters(f); navigate(f); }} className="w-[170px]" aria-label="Filter by return status">
          <option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </Select>
        <Button type="submit" variant="secondary">Apply</Button>
        {filters.search || filters.status ? <Button type="button" variant="ghost" onClick={() => { const f = { status: '', search: '' }; setFilters(f); navigate(f); }}>Clear</Button> : null}
      </FilterBar>

      <div className="table-wrap">
        {initial.items.length === 0 ? (
          <EmptyState icon={RotateCcw} title="No returns found" description={filters.search || filters.status ? 'Change the filters or clear the search.' : 'Create a return request against a shipped or delivered order.'} action={perms.create ? <Button onClick={() => setCreateOpen(true)}><Plus /> New return request</Button> : undefined} />
        ) : (
          <table className="data-table">
            <thead>
              <tr><SortTh k="returnNumber" label="Return / Order" /><SortTh k="order.customer.name" label="Customer" /><th>Returned items</th><SortTh k="reason" label="Reason" /><SortTh k="status" label="Status" /><SortTh k="createdAt" label="Created" /><th className="text-right">Action</th></tr>
              <tr><FilterTh k="ret" placeholder="Return" /><FilterTh k="customer" placeholder="Customer" /><FilterTh k="items" placeholder="Items" /><FilterTh k="reason" placeholder="Reason" /><FilterTh k="status" placeholder="Status" /><FilterTh k="created" placeholder="Created" /><th></th></tr>
            </thead>
            <tbody>
              {displayReturns.map((r) => (
                <tr key={r.id}>
                  <td><p className="font-mono text-xs font-bold text-ink">{r.returnNumber}</p><p className="mt-0.5 text-xs text-neutral-500">Order {r.order.orderNumber} · {r.order.channel.name}</p>{r.order.externalOrderId ? <p className="text-[11px] text-neutral-400">{r.order.externalOrderId}</p> : null}</td>
                  <td><p className="font-semibold">{r.order.customer.name}</p><p className="text-xs text-neutral-500">{r.order.customer.phone} · {r.order.customer.city}</p></td>
                  <td className="max-w-[240px]"><p className="text-xs font-semibold">{r.items.reduce((s, i) => s + i.quantity, 0)} unit(s) · {r.items.length} line(s)</p><p className="truncate text-xs text-neutral-500">{r.items.map((i, idx) => (<React.Fragment key={i.id}>{idx > 0 ? ', ' : null}<ProductQuickView variantId={i.variant.id}><Link href={`/variants/${i.variant.id}`} className="hover:underline">{i.variant.sku}</Link></ProductQuickView> × {i.quantity}</React.Fragment>))}</p></td>
                  <td className="max-w-[180px] text-sm"><p className="truncate">{r.reason}</p>{r.reasonCode ? null : <p className="text-[11px] text-neutral-400">Not classified</p>}</td>
                  <td><Badge variant={statusVariant(r.status)}>{r.status}</Badge></td>
                  <td className="whitespace-nowrap text-xs">{formatDate(r.createdAt, true)}<br /><span className="text-neutral-500">by {r.createdBy.name}</span></td>
                  <td className="text-right"><Button size="sm" variant="secondary" onClick={() => openReturn(r)}><Eye /> Process</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {detailId && detail ? (
        <ReturnDetailDialog key={detail.id} ret={detail} perms={perms} onClose={() => { setDetailId(null); setDetail(null); }} onUpdated={(updated) => { setDetail(updated); router.refresh(); }} />
      ) : null}
      {createOpen ? <CreateReturnDialog onClose={() => setCreateOpen(false)} onCreated={(ret) => { setCreateOpen(false); router.refresh(); openReturn(ret); }} /> : null}
    </div>
  );
}

function ReturnDetailDialog({ ret: initialRet, perms, onClose, onUpdated }: { ret: ReturnRow; perms: Perms; onClose: () => void; onUpdated: (ret: ReturnRow) => void }) {
  const { toast } = useToast();
  const [ret, setRet] = React.useState<ReturnRow>(initialRet);
  const [scan, setScan] = React.useState('');
  const [lastCode, setLastCode] = React.useState('');
  const [busy, setBusy] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ tone: 'success' | 'error'; title: string; message: string } | null>(null);
  const [conditions, setConditions] = React.useState<Record<string, string>>(() => Object.fromEntries(initialRet.items.map((i) => [i.id, 'RESALABLE'])));
  const [notes, setNotes] = React.useState('');
  const [confirmApprove, setConfirmApprove] = React.useState(false);
  const scanRef = React.useRef<HTMLInputElement>(null);
  const lastScanRef = React.useRef<{ code: string; at: number } | null>(null);
  const busyRef = React.useRef(false);

  const isFinal = FINAL.includes(ret.status);
  const canScan = perms.receive && ['REQUESTED', 'RECEIVED'].includes(ret.status) && ret.items.some((i) => i.receivedQty < i.quantity);

  React.useEffect(() => {
    if (canScan) scanRef.current?.focus();
  }, [canScan, ret.status]);

  function apply(updated: ReturnRow, message: string, tone: 'success' | 'error' = 'success', title = 'Updated') {
    setRet(updated); onUpdated(updated); setFeedback({ tone, title, message });
    if (tone === 'success') toast(message, 'success');
  }

  async function runScan(e: React.FormEvent) {
    e.preventDefault();
    const code = scan.trim(); if (!code) return;
    const now = Date.now(); const prev = lastScanRef.current;
    if (prev && prev.code === code && now - prev.at < 900) { setScan(''); return; }
    if (busyRef.current) return;
    busyRef.current = true; lastScanRef.current = { code, at: now };
    setBusy('scan'); setScan(''); setLastCode(code);
    try {
      const res = await apiFetch<{ return: ReturnRow; message: string }>(`/api/returns/${ret.id}/receive`, { method: 'POST', json: { sku: code, quantity: 1 } });
      scanTone('success');
      for (const i of res.return.items) invalidateProductQuickView(i.variant.product.id, i.variant.id);
      apply(res.return, res.message, 'success', res.return.status === 'RECEIVED' ? 'All return items received' : 'Return item received');
    } catch (err) {
      const apiCode = err instanceof ClientApiError ? err.code : '';
      scanTone('error');
      setFeedback({ tone: 'error', title: apiCode === 'WRONG_SKU' ? 'WRONG PRODUCT SCANNED' : 'Scan not accepted', message: err instanceof Error ? err.message : 'Could not receive item.' });
    } finally { busyRef.current = false; setBusy(null); scanRef.current?.focus(); }
  }

  async function saveInspection() {
    setBusy('inspect'); setFeedback(null);
    try {
      const res = await apiFetch<{ return: ReturnRow; message: string }>(`/api/returns/${ret.id}/inspect`, {
        method: 'POST',
        json: { inspectionNotes: notes || null, items: ret.items.map((i) => ({ itemId: i.id, condition: conditions[i.id] ?? 'RESALABLE', inspectedQty: i.receivedQty })) },
      });
      apply(res.return, res.message, 'success', 'Inspection saved');
    } catch (err) { setFeedback({ tone: 'error', title: 'Could not save inspection', message: err instanceof Error ? err.message : 'Inspection failed.' }); } finally { setBusy(null); }
  }

  async function approve() {
    setBusy('approve'); setFeedback(null);
    try {
      const res = await apiFetch<{ return: ReturnRow; message: string }>(`/api/returns/${ret.id}/restock`, { method: 'POST' });
      setConfirmApprove(false);
      for (const i of res.return.items) invalidateProductQuickView(i.variant.product.id, i.variant.id);
      apply(res.return, res.message, 'success', res.return.status === 'RESTOCKED' ? 'Return approved and restocked' : res.return.status === 'DAMAGED' ? 'Return closed as damaged' : 'Return closed as rejected');
    } catch (err) { setConfirmApprove(false); setFeedback({ tone: 'error', title: 'Could not approve return', message: err instanceof Error ? err.message : 'Approval failed.' }); } finally { setBusy(null); }
  }

  const resalableUnits = ret.items.filter((i) => i.condition === 'RESALABLE').reduce((s, i) => s + Math.max(0, i.inspectedQty - i.restockedQty), 0);
  const damagedUnits = ret.items.filter((i) => i.condition === 'DAMAGED').reduce((s, i) => s + i.inspectedQty, 0);
  const rejectedUnits = ret.items.filter((i) => i.condition === 'REJECTED').reduce((s, i) => s + i.inspectedQty, 0);
  const steps = ['REQUESTED', 'RECEIVED', 'INSPECTED'];
  const stepIndex = ret.status === 'REQUESTED' ? 0 : ret.status === 'RECEIVED' ? 1 : 2;

  return (
    <Dialog open onClose={onClose} title={`Return ${ret.returnNumber}`} description={`Order ${ret.order.orderNumber} · ${ret.order.channel.name} · requested ${formatDate(ret.createdAt, true)}`} size="xl" footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={statusVariant(ret.status)}>{ret.status}</Badge>
          {ret.order.externalOrderId ? <Badge variant="outline">{ret.order.externalOrderId}</Badge> : null}
          <span className="text-xs text-neutral-500">Customer: <strong className="text-neutral-700">{ret.order.customer.name}</strong> · {ret.order.customer.phone} · {ret.order.customer.city}</span>
        </div>

        {!isFinal ? (
          <ol className="flex flex-wrap gap-1.5">
            {steps.map((s, i) => <li key={s} className={cn('rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide', i <= stepIndex ? 'bg-neutral-900 text-white' : 'bg-neutral-100 text-neutral-400')}>{s}</li>)}
            <li className={cn('rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide', 'bg-neutral-100 text-neutral-400')}>RESTOCKED / DAMAGED / REJECTED</li>
          </ol>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-neutral-200 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Return reason</p>
            <p className="mt-1 text-sm font-medium">{ret.reasonCode ? returnReasonLabel(ret.reasonCode) : 'Not classified'}</p>
            {ret.reasonCode ? (ret.reasonNote ? <p className="mt-1 text-xs text-neutral-600">{ret.reasonNote}</p> : null) : <p className="mt-1 text-xs text-neutral-600">{ret.reason}</p>}
          </div>
          <div className="rounded-xl border border-neutral-200 p-3.5 text-xs text-neutral-600">
            <p>Requested by <strong>{ret.createdBy.name}</strong></p>
            {ret.receivedBy ? <p>Received by <strong>{ret.receivedBy.name}</strong>{ret.receivedAt ? ` · ${formatDate(ret.receivedAt, true)}` : ''}</p> : null}
            {ret.inspectedBy ? <p>Inspected by <strong>{ret.inspectedBy.name}</strong>{ret.inspectedAt ? ` · ${formatDate(ret.inspectedAt, true)}` : ''}</p> : null}
            {ret.restockedBy ? <p>Approved by <strong>{ret.restockedBy.name}</strong>{ret.restockedAt ? ` · ${formatDate(ret.restockedAt, true)}` : ''}</p> : null}
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-neutral-200">
          <table className="data-table">
            <thead><tr><th>SKU / Product</th><th>Variant</th><th className="text-right">Return qty</th><th className="text-right">Received</th><th className="text-right">Inspected</th><th className="text-right">Restocked</th><th>Condition</th></tr></thead>
            <tbody>
              {ret.items.map((i) => (
                <tr key={i.id}>
                  <td><p className="font-mono text-xs font-bold">{i.variant.sku}</p><p className="text-sm">{i.variant.product.name}</p></td>
                  <td className="whitespace-nowrap text-sm">{i.variant.colour.name} / {i.variant.size.label}</td>
                  <td className="text-right font-semibold tabular-nums">{i.quantity}</td>
                  <td className={cn('text-right font-semibold tabular-nums', i.receivedQty >= i.quantity ? 'text-emerald-700' : '')}>{i.receivedQty}/{i.quantity}</td>
                  <td className="text-right tabular-nums">{i.inspectedQty}</td>
                  <td className="text-right tabular-nums">{i.restockedQty}</td>
                  <td>{i.condition ? <Badge variant={i.condition === 'RESALABLE' ? 'success' : i.condition === 'DAMAGED' ? 'danger' : 'muted'}>{i.condition}</Badge> : <span className="text-xs text-neutral-400">Not inspected</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {feedback ? (
          feedback.tone === 'error' ? (
            <div role="alert" className="rounded-xl border-2 border-red-500 bg-red-50 px-4 py-3.5 text-red-900"><div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-red-600" /><div><p className="text-sm font-bold uppercase tracking-wide text-red-700">{feedback.title}</p><p className="mt-1 text-sm">{feedback.message}</p>{lastCode ? <p className="mt-1 font-mono text-xs">Scanned: {lastCode}</p> : null}</div></div></div>
          ) : (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-900"><div className="flex items-start gap-2.5"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" /><div><p className="text-sm font-bold">{feedback.title}</p><p className="mt-0.5 text-sm">{feedback.message}</p></div></div></div>
          )
        ) : null}

        {ret.status === 'REQUESTED' || ret.status === 'RECEIVED' ? (
          ret.items.some((i) => i.receivedQty < i.quantity) ? (
            perms.receive ? (
              <Card className="border-ink/20">
                <CardContent className="px-4 py-4">
                  <label htmlFor="return-scan" className="field-label">Scan returned item to receive it</label>
                  <form onSubmit={runScan} className="flex flex-col gap-2 sm:flex-row">
                    <div className="relative flex-1"><AlertTriangle className="pointer-events-none absolute left-3.5 top-1/2 hidden h-4 w-4 -translate-y-1/2" /><Input ref={scanRef} id="return-scan" value={scan} onChange={(e) => setScan(e.target.value)} placeholder="Scan product SKU / barcode or type SKU and press Enter" className="h-12 font-mono text-sm font-semibold uppercase placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:normal-case" autoComplete="off" disabled={busy === 'scan'} /></div>
                    <Button type="submit" size="lg" className="h-12" loading={busy === 'scan'}><RotateCcw /> Receive scanned item</Button>
                  </form>
                  <p className="mt-2 text-xs text-neutral-500">Only SKUs in this return are accepted. Receiving does not add stock — stock is restored only after inspection and approval.</p>
                </CardContent>
              </Card>
            ) : <Alert variant="info">Returned items must be scanned in by warehouse staff. Your role cannot receive items.</Alert>
          ) : null
        ) : null}

        {ret.status === 'RECEIVED' ? (
          perms.inspect ? (
            <Card>
              <CardContent className="space-y-4 px-4 py-4">
                <div><p className="section-title">Inspect returned items</p><p className="mt-0.5 text-xs text-neutral-500">Choose the condition of every received item. RESALABLE items can be added back to stock after approval. DAMAGED and REJECTED items are not restocked.</p></div>
                <div className="space-y-2">
                  {ret.items.map((i) => (
                    <div key={i.id} className="flex flex-col gap-2 rounded-xl border border-neutral-200 bg-neutral-50/50 p-3 sm:flex-row sm:items-center sm:justify-between">
                      <div><p className="text-sm font-semibold">{i.variant.product.name} <span className="font-normal text-neutral-500">· {i.variant.colour.name} / {i.variant.size.label}</span></p><p className="font-mono text-xs text-neutral-500">{i.variant.sku} · received {i.receivedQty} of {i.quantity}</p></div>
                      <div className="sm:w-[190px]"><Select value={conditions[i.id] ?? 'RESALABLE'} onChange={(e) => setConditions((c) => ({ ...c, [i.id]: e.target.value }))} aria-label={`Condition for ${i.variant.sku}`}><option value="RESALABLE">Resalable — restock after approval</option><option value="DAMAGED">Damaged — do not restock</option><option value="REJECTED">Rejected — do not restock</option></Select></div>
                    </div>
                  ))}
                </div>
                <Field label="Inspection notes (optional)" htmlFor="inspect-notes"><Textarea id="inspect-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Packaging condition, signs of use, damage details…" /></Field>
                <div className="flex justify-end"><Button loading={busy === 'inspect'} disabled={Boolean(busy)} onClick={saveInspection}><ShieldCheck /> Save inspection</Button></div>
              </CardContent>
            </Card>
          ) : <Alert variant="info">All items are received. A manager or administrator must inspect and approve the return.</Alert>
        ) : null}

        {ret.status === 'INSPECTED' ? (
          perms.restock ? (
            <Card>
              <CardContent className="space-y-3 px-4 py-4">
                <div><p className="section-title">Approval and stock posting</p><p className="mt-0.5 text-xs text-neutral-500">Stock is still unchanged. Approval posts RETURN movements for resalable units only.</p></div>
                {ret.inspectionNotes ? <p className="rounded-lg bg-neutral-50 px-3 py-2 text-sm text-neutral-700">Inspection notes: {ret.inspectionNotes}</p> : null}
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3"><p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">Resalable to restock</p><p className="mt-1 text-2xl font-bold tabular-nums text-emerald-900">{resalableUnits}</p></div>
                  <div className="rounded-xl border border-red-200 bg-red-50 p-3"><p className="text-[10px] font-semibold uppercase tracking-wide text-red-700">Damaged (no stock)</p><p className="mt-1 text-2xl font-bold tabular-nums text-red-900">{damagedUnits}</p></div>
                  <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3"><p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-600">Rejected (no stock)</p><p className="mt-1 text-2xl font-bold tabular-nums text-neutral-800">{rejectedUnits}</p></div>
                </div>
                {!confirmApprove ? (
                  <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-neutral-600">Final status will be <strong>{resalableUnits > 0 ? 'RESTOCKED' : damagedUnits > 0 ? 'DAMAGED' : 'REJECTED'}</strong>.</p><Button onClick={() => setConfirmApprove(true)}><CheckCircle2 /> Approve return…</Button></div>
                ) : (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5">
                    <p className="text-sm font-bold text-amber-900">Confirm approval of {ret.returnNumber}?</p>
                    <p className="mt-1 text-xs text-amber-900">{resalableUnits} resalable unit(s) will be added to on-hand stock. {damagedUnits} damaged and {rejectedUnits} rejected unit(s) will not be restocked. This cannot be undone.</p>
                    <div className="mt-3 flex flex-wrap gap-2"><Button loading={busy === 'approve'} disabled={Boolean(busy)} onClick={approve}><CheckCircle2 /> Yes, approve and post stock</Button><Button variant="secondary" onClick={() => setConfirmApprove(false)}>Go back</Button></div>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : <Alert variant="warning" title="Waiting for manager or administrator approval">Inspection is saved. Stock will not change until a manager or administrator approves the return.</Alert>
        ) : null}

        {isFinal ? (
          <Alert variant={ret.status === 'RESTOCKED' ? 'success' : ret.status === 'DAMAGED' ? 'warning' : 'info'} title={`Return closed: ${ret.status}`}>
            {ret.status === 'RESTOCKED' ? `${ret.items.reduce((s, i) => s + i.restockedQty, 0)} resalable unit(s) were added back to stock with RETURN ledger movements.` : ret.status === 'DAMAGED' ? 'The returned item(s) were inspected as damaged. No stock was added back.' : 'The return was rejected. No stock was added back.'}
            {ret.inspectionNotes ? ` Inspection notes: ${ret.inspectionNotes}` : ''}
          </Alert>
        ) : null}
      </div>
    </Dialog>
  );
}

interface SearchOrder { id: string; orderNumber: string; externalOrderId: string | null; status: string; orderDate: string; channel: { name: string }; customer: { name: string; phone: string; city: string }; items: { id: string; skuSnapshot: string; productNameSnapshot: string; variantLabelSnapshot: string; quantity: number; variant?: { id: string } }[] }

function CreateReturnDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (ret: ReturnRow) => void }) {
  const [orderSearch, setOrderSearch] = React.useState('');
  const [orders, setOrders] = React.useState<SearchOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = React.useState(false);
  const [selected, setSelected] = React.useState<SearchOrder | null>(null);
  const [qty, setQty] = React.useState<Record<string, string>>({});
  const [reasonCode, setReasonCode] = React.useState('');
  const [reasonNote, setReasonNote] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const searchOrders = React.useCallback(async (term: string) => {
    setOrdersLoading(true);
    try {
      const res = await apiFetch<{ items: SearchOrder[] }>(`/api/orders?status=SHIPPED,DELIVERED&search=${encodeURIComponent(term.trim())}&pageSize=20`);
      setOrders(res.items);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not search orders.'); } finally { setOrdersLoading(false); }
  }, []);

  React.useEffect(() => { void searchOrders(''); }, [searchOrders]);

  function chooseOrder(o: SearchOrder) {
    setSelected(o); setOrders([]); setQty(Object.fromEntries(o.items.map((i) => [i.id, '0']))); setError('');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('');
    if (!selected) { setError('Find and select the original order first.'); return; }
    const items = Object.entries(qty).filter(([, q]) => Number(q) > 0).map(([orderItemId, q]) => ({ orderItemId, quantity: Number(q) }));
    if (items.length === 0) { setError('Enter a return quantity of at least 1 for one or more items.'); return; }
    if (items.some((i) => !Number.isInteger(i.quantity))) { setError('Return quantities must be whole numbers.'); return; }
    if (!reasonCode) { setError('Select a return reason.'); return; }
    setBusy(true);
    try {
      const res = await apiFetch<{ return: ReturnRow }>('/api/returns', { method: 'POST', json: { orderId: selected.id, reasonCode, reasonNote: reasonNote.trim() || undefined, items } });
      onCreated(res.return);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not create return.'); } finally { setBusy(false); }
  }

  return (
    <Dialog open onClose={onClose} title="New return request" description="Search the original shipped or delivered order, choose the items and quantities, and give a reason. Stock is not changed now." size="lg">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        {!selected ? (
          <div>
            <label htmlFor="ret-order-search" className="field-label">Find order by order number, marketplace order ID, customer name or phone</label>
            <div className="flex gap-2">
              <div className="relative flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" /><Input id="ret-order-search" value={orderSearch} onChange={(e) => setOrderSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void searchOrders(orderSearch); } }} placeholder="Example: ZB-ORD-20261215-0006 or customer name" className="pl-9" /></div>
              <Button type="button" variant="secondary" loading={ordersLoading} onClick={() => searchOrders(orderSearch)}>Search orders</Button>
            </div>
            <div className="mt-3 max-h-[280px] space-y-2 overflow-y-auto">
              {orders.length === 0 && !ordersLoading ? <p className="rounded-xl border border-dashed border-neutral-300 px-4 py-6 text-center text-sm text-neutral-500">No shipped or delivered orders match. Only shipped or delivered orders can be returned.</p> : null}
              {orders.map((o) => (
                <button key={o.id} type="button" onClick={() => chooseOrder(o)} className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-white px-3.5 py-3 text-left hover:border-ink">
                  <div><p className="font-mono text-xs font-bold">{o.orderNumber}</p><p className="text-sm font-semibold">{o.customer.name} <span className="font-normal text-neutral-500">· {o.customer.phone} · {o.customer.city}</span></p><p className="text-xs text-neutral-500">{o.channel.name}{o.externalOrderId ? ` · ${o.externalOrderId}` : ''} · {formatDate(o.orderDate)} · {o.items.map((i) => `${i.skuSnapshot} × ${i.quantity}`).join(', ')}</p></div>
                  <Badge variant={statusVariant(o.status)}>{o.status}</Badge>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-3">
              <div><p className="font-mono text-xs font-bold">{selected.orderNumber}</p><p className="text-sm font-semibold">{selected.customer.name} · {selected.customer.phone} · {selected.customer.city}</p><p className="text-xs text-neutral-500">{selected.channel.name} · {formatDate(selected.orderDate)}</p></div>
              <Button type="button" size="sm" variant="secondary" onClick={() => { setSelected(null); void searchOrders(''); }}>Change order</Button>
            </div>
            <div>
              <p className="field-label">Items to return</p>
              <div className="space-y-2">
                {selected.items.map((i) => (
                  <div key={i.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 p-3">
                    <div>{i.variant?.id ? <ProductQuickView variantId={i.variant.id}><Link href={`/inventory?search=${encodeURIComponent(i.skuSnapshot)}`} className="font-mono text-xs font-bold hover:underline">{i.skuSnapshot}</Link></ProductQuickView> : <Link href={`/inventory?search=${encodeURIComponent(i.skuSnapshot)}`} className="font-mono text-xs font-bold hover:underline">{i.skuSnapshot}</Link>}<p className="text-sm">{i.variant?.id ? <ProductQuickView variantId={i.variant.id}><Link href={`/products?search=${encodeURIComponent(i.productNameSnapshot)}`} className="hover:underline">{i.productNameSnapshot}</Link></ProductQuickView> : <Link href={`/products?search=${encodeURIComponent(i.productNameSnapshot)}`} className="hover:underline">{i.productNameSnapshot}</Link>} · {i.variantLabelSnapshot}</p><p className="text-xs text-neutral-500">Ordered quantity: {i.quantity}</p></div>
                    <div className="w-[120px]"><label htmlFor={`ret-qty-${i.id}`} className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Return qty</label><Input id={`ret-qty-${i.id}`} type="number" min={0} max={i.quantity} step={1} value={qty[i.id] ?? '0'} onChange={(e) => setQty((q) => ({ ...q, [i.id]: e.target.value }))} className="text-right" /></div>
                  </div>
                ))}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Return reason" htmlFor="ret-reason-code"><Select id="ret-reason-code" required value={reasonCode} onChange={(e) => setReasonCode(e.target.value)}><option value="">Select reason</option>{RETURN_REASON_CODES.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}</Select></Field>
              <Field label="Note (optional)" htmlFor="ret-reason-note"><Input id="ret-reason-note" maxLength={300} value={reasonNote} onChange={(e) => setReasonNote(e.target.value)} placeholder="Extra detail, e.g. left shoe tight" /></Field>
            </div>
            <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}><Plus /> Create return request</Button></div>
          </>
        )}
      </form>
    </Dialog>
  );
}
