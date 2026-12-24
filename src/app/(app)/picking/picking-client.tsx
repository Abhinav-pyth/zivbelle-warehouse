'use client';

import * as React from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, CheckCircle2, ClipboardCheck, FileText, MapPin, PackageCheck, ScanLine, ShoppingCart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Input } from '@/components/ui/form';
import { EmptyState, PageHeader, Spinner } from '@/components/ui/feedback';
import { apiFetch, ClientApiError } from '@/lib/client';
import { cn, formatDate } from '@/lib/utils';
import { scanTone } from '@/lib/scan-feedback';
import { formatLocation } from '@/lib/location';
import { ProductQuickView } from '@/components/product-quick-view';
import { useSortable } from '@/lib/use-sortable';

interface OrderItemRow { id: string; skuSnapshot: string; productNameSnapshot: string; variantLabelSnapshot: string; quantity: number; pickedQty: number; packedQty: number; variant: { id: string; sku: string; barcodeValue: string; product: { id: string; name: string }; location: { code: string; rack: string | null; shelf: string | null; bin: string | null; warehouse: { code: string } } | null } }
interface QueueOrder { id: string; orderNumber: string; externalOrderId: string | null; status: string; orderDate: string; channel: { name: string }; customer: { name: string; city: string; state: string }; notes: string | null; items: OrderItemRow[] }
type Tab = 'picking' | 'packing';
interface Feedback { tone: 'success' | 'error'; title: string; message: string; code?: string }

export function PickingClient({ pickingQueue, packingQueue, initialOrderId, initialTab, permissions }: { pickingQueue: QueueOrder[]; packingQueue: QueueOrder[]; initialOrderId: string; initialTab: Tab; permissions: { pick: boolean; pack: boolean } }) {
  const [tab, setTab] = React.useState<Tab>(() => {
    if (initialTab === 'packing') return 'packing';
    if (initialOrderId && !pickingQueue.some((o) => o.id === initialOrderId) && packingQueue.some((o) => o.id === initialOrderId)) return 'packing';
    return initialTab;
  });
  const [pickQueue, setPickQueue] = React.useState<QueueOrder[]>(pickingQueue);
  const [packQueue, setPackQueue] = React.useState<QueueOrder[]>(packingQueue);
  const [pickId, setPickId] = React.useState<string>(() => (pickingQueue.some((o) => o.id === initialOrderId) ? initialOrderId : ''));
  const [packId, setPackId] = React.useState<string>(() => (packingQueue.some((o) => o.id === initialOrderId) ? initialOrderId : ''));
  const [scan, setScan] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<Feedback | null>(null);
  const [lastCode, setLastCode] = React.useState('');
  const inputRef = React.useRef<HTMLInputElement>(null);
  const busyRef = React.useRef(false);
  const lastScanRef = React.useRef<{ code: string; at: number } | null>(null);
  const tabRef = React.useRef<Tab>(tab);
  const pickIdRef = React.useRef(pickId);
  const packIdRef = React.useRef(packId);

  React.useEffect(() => { tabRef.current = tab; }, [tab]);
  React.useEffect(() => { pickIdRef.current = pickId; }, [pickId]);
  React.useEffect(() => { packIdRef.current = packId; }, [packId]);

  const queue = tab === 'picking' ? pickQueue : packQueue;
  const selectedId = tab === 'picking' ? pickId : packId;
  const order = queue.find((o) => o.id === selectedId) ?? null;
  const [colFilters, setColFilters] = React.useState<Record<string, string>>({});
  const { sortKey: pickSortKey, sortDir: pickSortDir, toggle: pickToggle, sorted: sortedItemsBase } = useSortable(order?.items ?? [], 'skuSnapshot', 'asc');
  const sortedItems = sortedItemsBase.filter((i) => {
    const get = (k: string) => (colFilters[k] ?? '').trim().toLowerCase();
    if (get('sku') && !`${i.skuSnapshot} ${i.productNameSnapshot}`.toLowerCase().includes(get('sku'))) return false;
    if (get('variant') && !`${i.variantLabelSnapshot}`.toLowerCase().includes(get('variant'))) return false;
    if (get('location') && !`${formatLocation(i.variant.location) ?? 'not assigned'}`.toLowerCase().includes(get('location'))) return false;
    return true;
  });
  const canScan = tab === 'picking' ? permissions.pick : permissions.pack;

  const refocus = React.useCallback(() => {
    window.setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select(); }, 0);
  }, []);

  const scrollToScan = React.useCallback(() => {
    if (typeof window === 'undefined' || window.innerWidth >= 1024) return;
    window.setTimeout(() => document.getElementById('pick-scan')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
  }, []);

  React.useEffect(() => {
    const onFocus = () => refocus();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refocus]);

  function switchTab(next: Tab) {
    setTab(next); setFeedback(null); setScan(''); lastScanRef.current = null;
    refocus();
  }

  function selectOrder(id: string) {
    if (tab === 'picking') setPickId(id); else setPackId(id);
    setFeedback(null); setScan(''); lastScanRef.current = null;
    refocus(); scrollToScan();
  }

  function selectNextOrder(forTab: Tab) {
    const list = forTab === 'picking' ? pickQueue : packQueue;
    const doneStatus = forTab === 'picking' ? 'PICKED' : 'PACKED';
    const next = list.find((o) => o.id !== selectedId && o.status !== doneStatus) ?? list.find((o) => o.id !== selectedId);
    if (next) selectOrder(next.id);
  }

  function moveToPacking(o: QueueOrder) {
    setPackQueue((prev) => (prev.some((x) => x.id === o.id) ? prev.map((x) => (x.id === o.id ? { ...o, status: 'PICKED' } : x)) : [...prev, { ...o, status: 'PICKED' }]));
    setPickQueue((prev) => prev.filter((x) => x.id !== o.id));
    setPickId('');
    setTab('packing'); setPackId(o.id); setFeedback(null); setScan('');
    refocus(); scrollToScan();
  }

  async function processCode(raw: string) {
    const code = raw.trim();
    if (!code) return;
    const o = tabRef.current === 'picking' ? pickQueue.find((x) => x.id === pickIdRef.current) : packQueue.find((x) => x.id === packIdRef.current);
    if (!o) { scanTone('error'); setFeedback({ tone: 'error', title: 'Select an order first', message: 'Choose an order from the queue, then scan its items.' }); setScan(''); return; }
    const now = Date.now();
    const prev = lastScanRef.current;
    if (prev && prev.code === code && now - prev.at < 900) { setScan(''); refocus(); return; }
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setScan(''); setLastCode(code); lastScanRef.current = { code, at: now };
    const activeTab = tabRef.current;
    try {
      const res = await apiFetch<{ order: QueueOrder; message: string }>(`/api/orders/${o.id}/${activeTab === 'picking' ? 'pick' : 'pack'}`, { method: 'POST', json: { sku: code, quantity: 1 } });
      if (activeTab === 'picking') setPickQueue((q) => q.map((x) => (x.id === res.order.id ? res.order : x)));
      else setPackQueue((q) => q.map((x) => (x.id === res.order.id ? res.order : x)));
      scanTone('success');
      setFeedback({
        tone: 'success',
        title: activeTab === 'picking' ? (res.order.status === 'PICKED' ? 'All items picked — order is ready for packing' : 'Correct item picked') : (res.order.status === 'PACKED' ? 'Packing complete — all items verified' : 'Correct item packed'),
        message: res.message,
      });
    } catch (err) {
      const apiCode = err instanceof ClientApiError ? err.code : '';
      setFeedback({
        tone: 'error', code: apiCode || undefined,
        title: apiCode === 'WRONG_SKU' ? 'WRONG PRODUCT SCANNED' : apiCode === 'ALREADY_PICKED' || apiCode === 'ALREADY_PACKED' ? 'Item already completed' : 'Scan not accepted',
        message: err instanceof Error ? err.message : 'The scan could not be processed.',
      });
      scanTone('error');
    } finally {
      busyRef.current = false; setBusy(false);
      refocus();
    }
  }

  return (
    <div onMouseDown={(e) => { const el = e.target as HTMLElement; if (!el.closest('input,button,a,select,textarea')) refocus(); }}>
      <PageHeader title="Picking & Packing" description="Scan every item against the order. Wrong SKUs are rejected. Packing completes only after every unit is scanned again." />

      <div className="mb-4 inline-flex rounded-xl border border-neutral-200 bg-white p-1">
        <button type="button" onClick={() => switchTab('picking')} className={cn('flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold', tab === 'picking' ? 'bg-ink text-white' : 'text-neutral-600 hover:bg-neutral-100')}><ClipboardCheck className="h-4 w-4" /> Picking <span className={cn('rounded-full px-1.5 py-0.5 text-[10px] font-bold', tab === 'picking' ? 'bg-white/15 text-white' : 'bg-neutral-100 text-neutral-600')}>{pickQueue.length}</span></button>
        <button type="button" onClick={() => switchTab('packing')} className={cn('flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold', tab === 'packing' ? 'bg-ink text-white' : 'text-neutral-600 hover:bg-neutral-100')}><PackageCheck className="h-4 w-4" /> Packing <span className={cn('rounded-full px-1.5 py-0.5 text-[10px] font-bold', tab === 'packing' ? 'bg-white/15 text-white' : 'bg-neutral-100 text-neutral-600')}>{packQueue.length}</span></button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div>
          <Card>
            <CardHeader className="pb-2.5"><CardTitle className="text-sm">{tab === 'picking' ? 'Orders to pick' : 'Orders to pack'}</CardTitle><CardDescription className="text-xs">{tab === 'picking' ? 'Reserved orders waiting for items to be scanned.' : 'Picked orders waiting to be scanned and packed again.'}</CardDescription></CardHeader>
            <CardContent className="px-3 pb-3">
              {queue.length === 0 ? (
                <div className="px-2 py-6 text-center text-sm text-neutral-500">{tab === 'picking' ? 'No orders are waiting for picking.' : 'No picked orders are waiting for packing.'}<div className="mt-2"><Link href="/orders" className="text-xs font-semibold text-ink underline underline-offset-2">Go to Orders</Link></div></div>
              ) : (
                <ul className="max-h-[62vh] space-y-2 overflow-y-auto pr-0.5">
                  {queue.map((o) => {
                    const done = tab === 'picking' ? o.items.reduce((s, i) => s + i.pickedQty, 0) : o.items.reduce((s, i) => s + i.packedQty, 0);
                    const total = o.items.reduce((s, i) => s + i.quantity, 0);
                    const active = o.id === selectedId;
                    return (
                      <li key={o.id}>
                        <button type="button" onClick={() => selectOrder(o.id)} className={cn('w-full rounded-xl border p-3 text-left transition-colors', active ? 'border-ink bg-ink text-white' : 'border-neutral-200 bg-white hover:border-neutral-400')}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0"><p className={cn('font-mono text-xs font-bold', active ? 'text-white' : 'text-ink')}>{o.orderNumber}</p><p className={cn('mt-0.5 truncate text-sm font-semibold', active ? 'text-white' : 'text-ink')}>{o.customer.name}</p><p className={cn('truncate text-xs', active ? 'text-neutral-300' : 'text-neutral-500')}>{o.channel.name} · {o.customer.city}</p></div>
                            <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold', active ? 'bg-white/15 text-white' : 'bg-neutral-100 text-neutral-600')}>{done}/{total}</span>
                          </div>
                          <div className={cn('mt-2 h-1.5 w-full overflow-hidden rounded-full', active ? 'bg-white/20' : 'bg-neutral-100')}><div className={cn('h-full rounded-full', active ? 'bg-white' : 'bg-ink')} style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
                          <p className={cn('mt-1.5 text-[11px]', active ? 'text-neutral-300' : 'text-neutral-500')}>{o.status === 'PICKED' && tab === 'picking' ? 'Picked — ready to move to packing' : o.status === 'PACKED' && tab === 'packing' ? 'Packed — ready for dispatch' : `${o.items.length} line(s) · ${o.status}`}</p>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0">
          {!order ? (
            <Card><CardContent><EmptyState icon={tab === 'picking' ? ClipboardCheck : PackageCheck} title={queue.length === 0 ? (tab === 'picking' ? 'Nothing to pick right now' : 'Nothing to pack right now') : 'Select an order from the queue'} description={queue.length === 0 ? (tab === 'picking' ? 'New orders must be reserved first. Open Orders, reserve stock for a NEW order, then return here.' : 'Complete picking for an order to move it into packing.') : 'The order items and scan box appear here.'} action={queue.length === 0 ? <Link href="/orders" className="inline-flex h-10 items-center gap-2 rounded-lg bg-ink px-4 text-sm font-semibold text-white"><ShoppingCart className="h-4 w-4" /> Open Orders</Link> : undefined} /></CardContent></Card>
          ) : (
            <div className="space-y-4">
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><CardTitle className="font-mono">{order.orderNumber}</CardTitle><CardDescription className="mt-1">{order.channel.name}{order.externalOrderId ? ` · ${order.externalOrderId}` : ''} · {order.customer.name} · {order.customer.city}, {order.customer.state} · {formatDate(order.orderDate, true)}</CardDescription></div>
                    <Badge variant={statusVariant(order.status)}>{order.status}</Badge>
                  </div>
                  {order.notes ? <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Order note: {order.notes}</p> : null}
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto rounded-xl border border-neutral-200">
                    <table className="data-table">
                      <thead>
                        <tr><th className="cursor-pointer select-none hover:bg-neutral-50" onClick={() => pickToggle('skuSnapshot')}>SKU / Product{pickSortKey === 'skuSnapshot' ? (pickSortDir === 'asc' ? ' ▲' : ' ▼') : ''}</th><th className="cursor-pointer select-none hover:bg-neutral-50" onClick={() => pickToggle('variantLabelSnapshot')}>Variant{pickSortKey === 'variantLabelSnapshot' ? (pickSortDir === 'asc' ? ' ▲' : ' ▼') : ''}</th><th>Picking location</th><th className="text-right">Ordered</th><th className="text-right">{tab === 'picking' ? 'Picked' : 'Packed'}</th><th>Progress</th></tr>
                        <tr><th className="p-1"><input className="w-full rounded border border-neutral-200 px-1.5 py-1 text-xs" value={colFilters['sku'] ?? ''} onChange={(e) => setColFilters((f) => ({ ...f, sku: e.target.value }))} placeholder="Filter" /></th><th className="p-1"><input className="w-full rounded border border-neutral-200 px-1.5 py-1 text-xs" value={colFilters['variant'] ?? ''} onChange={(e) => setColFilters((f) => ({ ...f, variant: e.target.value }))} placeholder="Filter" /></th><th className="p-1"><input className="w-full rounded border border-neutral-200 px-1.5 py-1 text-xs" value={colFilters['location'] ?? ''} onChange={(e) => setColFilters((f) => ({ ...f, location: e.target.value }))} placeholder="Filter" /></th><th></th><th></th><th></th></tr>
                      </thead>
                      <tbody>
                        {sortedItems.map((i) => {
                          const done = tab === 'picking' ? i.pickedQty : i.packedQty;
                          const complete = done >= i.quantity;
                          return (
                            <tr key={i.id} className={complete ? 'bg-emerald-50/50' : undefined}>
                                                             <td><ProductQuickView variantId={i.variant.id}><Link href={`/variants/${i.variant.id}`} className="font-mono text-xs font-bold hover:underline">{i.skuSnapshot}</Link></ProductQuickView><p className="text-sm"><ProductQuickView variantId={i.variant.id}><Link href={`/products/${i.variant.product.id}`} className="hover:underline">{i.productNameSnapshot}</Link></ProductQuickView></p></td>
                              <td className="whitespace-nowrap text-sm">{i.variantLabelSnapshot}</td>
                              <td className="whitespace-nowrap text-xs">{formatLocation(i.variant.location) ? <span className="inline-flex items-center gap-1 font-semibold"><MapPin className="h-3.5 w-3.5 text-neutral-400" />{formatLocation(i.variant.location)}</span> : <span className="text-neutral-400">Not assigned</span>}</td>
                              <td className="text-right font-semibold tabular-nums">{i.quantity}</td>
                              <td className={cn('text-right font-bold tabular-nums', complete ? 'text-emerald-700' : 'text-ink')}>{done}/{i.quantity}</td>
                              <td className="min-w-[120px]"><div className="flex items-center gap-2"><div className="h-2 flex-1 overflow-hidden rounded-full bg-neutral-100"><div className={cn('h-full rounded-full', complete ? 'bg-emerald-600' : 'bg-ink')} style={{ width: `${Math.min(100, (done / i.quantity) * 100)}%` }} /></div>{complete ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> : null}</div></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {order.status === 'PICKED' && tab === 'picking' ? (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                      <p className="text-sm font-semibold text-emerald-900">Every item is picked. Send this order to packing for a second scan.</p>
                      <div className="flex flex-wrap gap-2">
                        <Button onClick={() => moveToPacking(order)}>Move to packing <ArrowRight /></Button>
                        {pickQueue.length > 1 ? <Button variant="secondary" onClick={() => selectNextOrder('picking')}>Next order</Button> : null}
                      </div>
                    </div>
                  ) : order.status === 'PACKING' || order.status === 'PACKED' ? (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                      <p className="text-sm font-semibold text-emerald-900">{order.status === 'PACKED' ? 'Packing is complete. Dispatch the order with courier and AWB on the Orders page.' : 'Packing is in progress. Scan the remaining items to finish.'}</p>
                      <div className="flex flex-wrap gap-2">
                        <a href={`/api/orders/${order.id}/packing-slip`} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-lg border border-neutral-300 bg-white px-4 text-sm font-semibold text-ink hover:bg-neutral-100"><FileText className="h-4 w-4" /> Packing slip PDF</a>
                        {order.status === 'PACKED' ? <Link href={`/orders?search=${encodeURIComponent(order.orderNumber)}`} className="inline-flex h-10 items-center gap-2 rounded-lg bg-ink px-4 text-sm font-semibold text-white hover:bg-neutral-800">Dispatch in Orders <ArrowRight className="h-4 w-4" /></Link> : null}
                        {packQueue.length > 1 ? <Button variant="secondary" onClick={() => selectNextOrder('packing')}>Next order</Button> : null}
                      </div>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              <Card className={cn('border-2', feedback?.tone === 'error' ? 'border-red-500' : 'border-ink/20')}>
                <CardContent className="px-4 py-4">
                  <label htmlFor="pick-scan" className="field-label">{tab === 'picking' ? 'Scan item to pick' : 'Scan item to verify packing'} {lastCode ? <span className="ml-1 font-mono text-[11px] font-normal normal-case text-neutral-400">last: {lastCode}</span> : null}</label>
                  <form onSubmit={(e) => { e.preventDefault(); void processCode(scan); }} className="flex flex-col gap-2 sm:flex-row">
                    <div className="relative flex-1">
                      <ScanLine className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-neutral-500" />
                      <Input ref={inputRef} id="pick-scan" value={scan} onChange={(e) => setScan(e.target.value)} placeholder={canScan ? 'Scan SKU / barcode and press Enter (or type SKU manually)' : 'Your role cannot perform this scan'} disabled={!canScan || busy} className="h-14 pl-11 font-mono text-base font-semibold uppercase placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:normal-case" autoComplete="off" autoCapitalize="characters" spellCheck={false} />
                    </div>
                    <Button type="submit" size="lg" className="h-14" loading={busy} disabled={!canScan}><ScanLine /> {busy ? 'Checking' : tab === 'picking' ? 'Verify pick' : 'Verify pack'}</Button>
                  </form>
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-500">
                    <span className="inline-flex items-center gap-1.5">{busy ? <Spinner className="h-3.5 w-3.5" /> : <span className="h-2 w-2 rounded-full bg-emerald-500" />}{busy ? 'Checking scanned SKU…' : 'Scanner ready — one unit per scan'}</span>
                    <span>Wrong SKU scans are rejected and not counted.</span>
                  </div>

                  {feedback ? (
                    feedback.tone === 'error' ? (
                      <div role="alert" className="mt-3 rounded-xl border-2 border-red-500 bg-red-50 px-4 py-3.5 text-red-900">
                        <div className="flex items-start gap-3">
                          <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-red-600" />
                          <div className="min-w-0"><p className="text-base font-bold uppercase tracking-wide text-red-700">{feedback.title}</p><p className="mt-1 text-sm break-words">{feedback.message}</p>{feedback.code === 'WRONG_SKU' ? <p className="mt-2 text-xs font-semibold">Remove this product from the box. Scan only the SKUs listed in this order.</p> : null}</div>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-emerald-900">
                        <div className="flex items-start gap-3"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" /><div className="min-w-0"><p className="text-sm font-bold">{feedback.title}</p><p className="mt-0.5 text-sm break-words">{feedback.message}</p></div></div>
                      </div>
                    )
                  ) : null}
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
