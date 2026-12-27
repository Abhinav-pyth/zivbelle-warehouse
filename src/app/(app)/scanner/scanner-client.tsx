'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  AlertTriangle, Camera, CheckCircle2, ClipboardCheck, ListChecks, MapPin, Package, PackageCheck,
  PackageMinus, PackagePlus, ScanLine, Search, Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Field, Input, Select } from '@/components/ui/form';
import { Alert, PageHeader, Spinner } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch, ClientApiError } from '@/lib/client';
import { cn, formatCurrency } from '@/lib/utils';
import { ProductQuickView, invalidateProductQuickView } from '@/components/product-quick-view';
import { scanTone } from '@/lib/scan-feedback';
import { formatLocation } from '@/lib/location';

const CameraScannerDialog = dynamic(() => import('@/components/scanner/camera-scanner-dialog').then((m) => m.CameraScannerDialog), {
  ssr: false,
  loading: () => null,
});

type Mode = 'LOOKUP' | 'STOCK_IN' | 'STOCK_OUT' | 'PICKING' | 'PACKING' | 'STOCK_COUNT' | 'RETURNS';

const MODES: { value: Mode; label: string; short: string; icon: React.ComponentType<{ className?: string }>; permission?: string }[] = [
  { value: 'LOOKUP', label: 'Product Lookup', short: 'Lookup', icon: Search },
  { value: 'STOCK_IN', label: 'Stock In', short: 'Stock In', icon: PackagePlus, permission: 'inventory.receive' },
  { value: 'STOCK_OUT', label: 'Stock Out', short: 'Stock Out', icon: PackageMinus, permission: 'inventory.stockout' },
  { value: 'PICKING', label: 'Picking Verification', short: 'Picking', icon: ClipboardCheck, permission: 'orders.pick' },
  { value: 'PACKING', label: 'Packing Verification', short: 'Packing', icon: PackageCheck, permission: 'orders.pack' },
  { value: 'STOCK_COUNT', label: 'Stock Counting', short: 'Count', icon: ListChecks, permission: 'inventory.count' },
  { value: 'RETURNS', label: 'Returns Processing', short: 'Returns', icon: Undo2, permission: 'returns.receive' },
];

interface ScanVariant {
  id: string; productId: string; sku: string; barcodeValue: string; productName: string; designCode: string; category: string; imageUrl: string | null;
  colour: string; size: string; sellingPrice: number; location: string | null; onHand: number; reserved: number; available: number;
  reorderLevel: number; damaged: number; isActive: boolean;
}
interface QueueOrder {
  id: string; orderNumber: string; status: string; channel: { name: string }; customer: { name: string };
  items: { id: string; skuSnapshot: string; productNameSnapshot: string; variantLabelSnapshot: string; quantity: number; pickedQty: number; packedQty: number; variant?: { location?: { code: string; rack: string | null; shelf: string | null; bin: string | null; warehouse: { code: string } } | null } | null }[];
}
interface QueueReturn {
  id: string; returnNumber: string; status: string; order: { orderNumber: string; customer: { name: string } };
  items: { id: string; quantity: number; receivedQty: number; condition: string | null; variant: { id: string; sku: string; product: { name: string; id?: string }; colour: { name: string }; size: { label: string } } }[];
}
interface CountSummary { id: string; countNumber: string; warehouse: { name: string }; _count: { items: number } }
interface Feedback { tone: 'success' | 'error' | 'info'; title: string; message: string; code?: string }
interface QueuedScan { id: string; key: string; mode: Mode; endpoint: string; body: unknown; createdAt: number }

export function ScannerClient({ suppliers, draftCounts, permissions }: { suppliers: { id: string; name: string }[]; draftCounts: CountSummary[]; permissions: string[] }) {
  const { toast } = useToast();
  const [mode, setMode] = React.useState<Mode>('LOOKUP');
  const [code, setCode] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [flushing, setFlushing] = React.useState(false);
  const [cameraOpen, setCameraOpen] = React.useState(false);
  const autoOpenedCameraRef = React.useRef(false);
  React.useEffect(() => {
    if (autoOpenedCameraRef.current) return;
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      autoOpenedCameraRef.current = true;
      setCameraOpen(true);
    }
  }, []);
  const [feedback, setFeedback] = React.useState<Feedback | null>(null);
  const [variant, setVariant] = React.useState<ScanVariant | null>(null);
  const [lastScanned, setLastScanned] = React.useState('');
  const [scanCount, setScanCount] = React.useState(0);
  const [queuedScans, setQueuedScans] = React.useState<QueuedScan[]>(() => {
    if (typeof window === 'undefined') return [];
    try { return JSON.parse(window.localStorage.getItem('ziv-scan-queue') ?? '[]') as QueuedScan[]; } catch { return []; }
  });

  // Mode options
  const [qtyIn, setQtyIn] = React.useState('1');
  const [supplierId, setSupplierId] = React.useState('');
  const [purchaseRef, setPurchaseRef] = React.useState('');
  const [stockInDate, setStockInDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [qtyOut, setQtyOut] = React.useState('1');
  const [stockOutReason, setStockOutReason] = React.useState('');
  const [stockOutRef, setStockOutRef] = React.useState('');

  // Queues
  const [orders, setOrders] = React.useState<QueueOrder[]>([]);
  const [returns, setReturns] = React.useState<QueueReturn[]>([]);
  const [counts, setCounts] = React.useState<CountSummary[]>(draftCounts);
  const [selectedOrderId, setSelectedOrderId] = React.useState('');
  const [selectedReturnId, setSelectedReturnId] = React.useState('');
  const [selectedCountId, setSelectedCountId] = React.useState('');
  const [queueLoading, setQueueLoading] = React.useState(false);

  const inputRef = React.useRef<HTMLInputElement>(null);
  const busyRef = React.useRef(false);
  const scanQueueRef = React.useRef<string[]>([]);
  const pendingRequestRef = React.useRef<{ endpoint: string; body: unknown; key: string } | null>(null);

  React.useEffect(() => {
    try { window.localStorage.setItem('ziv-scan-queue', JSON.stringify(queuedScans)); } catch { /* ignore */ }
  }, [queuedScans]);

  const flushQueuedScans = React.useCallback(async () => {
    if (queuedScans.length === 0) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      toast('Still offline. Connect to the network, then send the queued scans.', 'warning');
      return;
    }
    setFlushing(true);
    let remaining = [...queuedScans];
    let sent = 0;
    for (const item of queuedScans) {
      try {
        await apiFetch(item.endpoint, { method: 'POST', json: item.body });
        remaining = remaining.filter((x) => x.id !== item.id);
        sent += 1;
        setQueuedScans(remaining);
      } catch (err) {
        const rawMessage = err instanceof Error ? err.message : 'The queued scan could not be sent.';
        const networkFailure = rawMessage.toLowerCase().includes('fetch') || (typeof navigator !== 'undefined' && !navigator.onLine);
        if (networkFailure) break;
        remaining = remaining.filter((x) => x.id !== item.id);
        setQueuedScans(remaining);
      }
    }
    setFlushing(false);
    if (sent > 0) toast(`${sent} queued scan${sent === 1 ? '' : 's'} sent.`, 'success');
    else if (remaining.length > 0) toast('The network is not ready. Queued scans are still saved on this device.', 'warning');
  }, [queuedScans, toast]);

  React.useEffect(() => {
    const handler = () => { void flushQueuedScans(); };
    window.addEventListener('online', handler);
    return () => window.removeEventListener('online', handler);
  }, [flushQueuedScans]);
  const lastScanRef = React.useRef<{ code: string; at: number } | null>(null);
  const cameraOpenRef = React.useRef(false);
  const modeRef = React.useRef<Mode>('LOOKUP');
  const selectedRef = React.useRef({ orderId: '', returnId: '', countId: '', qtyIn: '1', qtyOut: '1', reason: '', ref: '', supplierId: '', purchaseRef: '', date: '' });

  React.useEffect(() => { cameraOpenRef.current = cameraOpen; }, [cameraOpen]);
  React.useEffect(() => { modeRef.current = mode; }, [mode]);
  React.useEffect(() => {
    selectedRef.current = { orderId: selectedOrderId, returnId: selectedReturnId, countId: selectedCountId, qtyIn, qtyOut, reason: stockOutReason, ref: stockOutRef, supplierId, purchaseRef, date: stockInDate };
  });

  const refocus = React.useCallback(() => {
    if (cameraOpenRef.current) return;
    window.setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select(); }, 0);
  }, []);

  const loadQueues = React.useCallback(async (m: Mode) => {
    if (!['PICKING', 'PACKING', 'RETURNS', 'STOCK_COUNT'].includes(m)) return;
    setQueueLoading(true);
    try {
      if (m === 'PICKING' || m === 'PACKING') {
        const status = m === 'PICKING' ? 'CONFIRMED,PICKING' : 'PICKED,PACKING';
        const res = await apiFetch<{ items: QueueOrder[] }>(`/api/orders?status=${status}&pageSize=100`);
        setOrders(res.items);
      } else if (m === 'RETURNS') {
        const res = await apiFetch<{ items: QueueReturn[] }>('/api/returns?status=REQUESTED,RECEIVED');
        setReturns(res.items);
      } else {
        const res = await apiFetch<{ items: (CountSummary & { status: string })[] }>('/api/inventory/stock-count');
        setCounts(res.items.filter((c) => c.status === 'DRAFT'));
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not load the work queue.', 'error');
    } finally { setQueueLoading(false); }
  }, [toast]);

  React.useEffect(() => {
    inputRef.current?.focus();
    const onWinFocus = () => refocus();
    window.addEventListener('focus', onWinFocus);
    return () => window.removeEventListener('focus', onWinFocus);
  }, [refocus]);

  function resetScanState() {
    setFeedback(null); setVariant(null); setLastScanned(''); lastScanRef.current = null;
  }

  function chooseMode(next: Mode) {
    const def = MODES.find((m) => m.value === next);
    if (def?.permission && !permissions.includes(def.permission)) { toast('Your role does not allow this scan mode.', 'warning'); return; }
    setMode(next); setCode(''); resetScanState();
    void loadQueues(next);
    refocus();
  }

  const lookup = React.useCallback(async (scanCode: string) => {
    const res = await apiFetch<{ variant: ScanVariant }>('/api/scanner/lookup', { method: 'POST', json: { code: scanCode } });
    return res.variant;
  }, []);

  async function processCode(raw: string) {
    const scan = raw.trim();
    if (!scan) return;
    const now = Date.now();
    const mutating = modeRef.current !== 'LOOKUP';
    const scanKey = mutating ? `${Date.now()}-${Math.random().toString(36).slice(2)}` : undefined;
    pendingRequestRef.current = null;
    const prev = lastScanRef.current;
    if (prev && prev.code === scan && now - prev.at < 250) { setCode(''); refocus(); return; }
    if (busyRef.current) {
      scanQueueRef.current.push(scan);
      setCode('');
      if (!cameraOpenRef.current) refocus();
      return;
    }
    busyRef.current = true; lastScanRef.current = { code: scan, at: now };
    setBusy(true); setLastScanned(scan); setCode('');
    const m = modeRef.current;
    const sel = selectedRef.current;
    let nextVariant: ScanVariant | null = null;
    let fb: Feedback = { tone: 'info', title: 'Scanning', message: '' };
    try {
      if (m === 'LOOKUP') {
        nextVariant = await lookup(scan);
        fb = { tone: 'success', title: 'Product found', message: `${nextVariant.productName} · ${nextVariant.colour} / ${nextVariant.size}` };
      } else if (m === 'STOCK_IN') {
        const quantity = Math.trunc(Number(sel.qtyIn));
        if (!Number.isInteger(quantity) || quantity < 1) throw new Error('Enter a received quantity of at least 1 before scanning.');
        const stockInBody = { sku: scan, quantity, supplierId: sel.supplierId || null, purchaseReference: sel.purchaseRef.trim() || null, date: sel.date || null, idempotencyKey: scanKey };
        pendingRequestRef.current = { endpoint: '/api/inventory/stock-in', body: stockInBody, key: scanKey! };
        const res = await apiFetch<{ message: string; variant: ScanVariant }>('/api/inventory/stock-in', {
          method: 'POST', json: stockInBody,
        });
        nextVariant = res.variant;
        invalidateProductQuickView(res.variant.productId, res.variant.id);
        fb = { tone: 'success', title: 'Stock received', message: res.message };
      } else if (m === 'STOCK_OUT') {
        const quantity = Math.trunc(Number(sel.qtyOut));
        if (!Number.isInteger(quantity) || quantity < 1) throw new Error('Enter a stock-out quantity of at least 1 before scanning.');
        if (sel.reason.trim().length < 3) throw new Error('Enter a reason for stock out before scanning.');
        const stockOutBody = { sku: scan, quantity, reason: sel.reason.trim(), reference: sel.ref.trim() || null, idempotencyKey: scanKey };
        pendingRequestRef.current = { endpoint: '/api/inventory/stock-out', body: stockOutBody, key: scanKey! };
        const res = await apiFetch<{ message: string; variant: ScanVariant }>('/api/inventory/stock-out', {
          method: 'POST', json: stockOutBody,
        });
        nextVariant = res.variant;
        invalidateProductQuickView(res.variant.productId, res.variant.id);
        fb = { tone: 'success', title: 'Stock out recorded', message: res.message };
      } else if (m === 'PICKING' || m === 'PACKING') {
        if (!sel.orderId) throw new Error(m === 'PICKING' ? 'Select an order to pick before scanning.' : 'Select an order to pack before scanning.');
        const orderEndpoint = `/api/orders/${sel.orderId}/${m === 'PICKING' ? 'pick' : 'pack'}`;
        const orderBody = { sku: scan, quantity: 1, idempotencyKey: scanKey };
        pendingRequestRef.current = { endpoint: orderEndpoint, body: orderBody, key: scanKey! };
        const res = await apiFetch<{ order: QueueOrder; message: string }>(orderEndpoint, { method: 'POST', json: orderBody });
        setOrders((prevOrders) => prevOrders.map((o) => (o.id === res.order.id ? res.order : o)));
        try { nextVariant = await lookup(scan); } catch { nextVariant = null; }
        fb = { tone: 'success', title: m === 'PICKING' ? (res.order.status === 'PICKED' ? 'Order fully picked' : 'Pick verified') : (res.order.status === 'PACKED' ? 'Packing complete' : 'Pack verified'), message: res.message };
      } else if (m === 'STOCK_COUNT') {
        if (!sel.countId) throw new Error('Select or create a stock count session before scanning.');
        const countEndpoint = `/api/inventory/stock-count/${sel.countId}/scan`;
        const countBody = { sku: scan, quantity: 1, idempotencyKey: scanKey };
        pendingRequestRef.current = { endpoint: countEndpoint, body: countBody, key: scanKey! };
        const res = await apiFetch<{ message: string }>(countEndpoint, { method: 'POST', json: countBody });
        try { nextVariant = await lookup(scan); } catch { nextVariant = null; }
        fb = { tone: 'success', title: 'Count recorded', message: res.message };
      } else if (m === 'RETURNS') {
        if (!sel.returnId) throw new Error('Select a return request before scanning.');
        const returnEndpoint = `/api/returns/${sel.returnId}/receive`;
        const returnBody = { sku: scan, quantity: 1, idempotencyKey: scanKey };
        pendingRequestRef.current = { endpoint: returnEndpoint, body: returnBody, key: scanKey! };
        const res = await apiFetch<{ return: QueueReturn; message: string }>(returnEndpoint, { method: 'POST', json: returnBody });
        setReturns((prevReturns) => prevReturns.map((r) => (r.id === res.return.id ? res.return : r)));
        try { nextVariant = await lookup(scan); } catch { nextVariant = null; }
        fb = { tone: 'success', title: res.return.status === 'RECEIVED' ? 'All return items received' : 'Return item received', message: res.message };
      } else {
        throw new Error('Unsupported scan mode.');
      }
      setScanCount((n) => n + 1);
    } catch (err) {
      const apiCode = err instanceof ClientApiError ? err.code : '';
      const isWrongSku = apiCode === 'WRONG_SKU';
      const rawMessage = err instanceof Error ? err.message : 'The scan could not be processed.';
      const networkFailure = rawMessage.toLowerCase().includes('fetch') || (typeof navigator !== 'undefined' && !navigator.onLine);
      const pending = pendingRequestRef.current;
      if (networkFailure && pending) {
        setQueuedScans((prev) => [...prev, {
          id: `${pending.key}-${Date.now()}`,
          key: pending.key,
          mode: modeRef.current,
          endpoint: pending.endpoint,
          body: pending.body,
          createdAt: Date.now(),
        }]);
        fb = {
          tone: 'info',
          title: 'Scan queued',
          message: 'No connection. The scan was saved and will be sent when the network returns.',
        };
        nextVariant = null;
      } else {
        fb = {
          tone: 'error',
          code: apiCode || undefined,
          title: networkFailure ? 'Network error' : (isWrongSku ? 'WRONG PRODUCT SCANNED' : apiCode === 'INSUFFICIENT_STOCK' ? 'Not enough stock' : 'Scan not accepted'),
          message: networkFailure ? 'The scan was not recorded. Check the connection and retry.' : rawMessage,
        };
        nextVariant = null;
      }
    } finally {
      setVariant(nextVariant);
      setFeedback(fb);
      if (fb.tone === 'success') scanTone('success');
      else if (fb.tone === 'error') scanTone('error');
      busyRef.current = false; setBusy(false);
      if (!cameraOpenRef.current) refocus();
      const nextQueued = scanQueueRef.current.shift();
      if (nextQueued) {
        window.setTimeout(() => { void processCode(nextQueued); }, 0);
      }
    }
  }

  function onCameraDetected(text: string) {
    void processCode(text);
  }

  const activeOrder = orders.find((o) => o.id === selectedOrderId) ?? null;
  const activeReturn = returns.find((r) => r.id === selectedReturnId) ?? null;
  const modeDef = MODES.find((m) => m.value === mode)!;
  const configKeyDown = (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); refocus(); } };

  return (
    <div onMouseDown={(e) => { const el = e.target as HTMLElement; if (!el.closest('input,select,textarea,button,a,[role="button"],video')) refocus(); }}>
      <PageHeader
        title="Barcode Scanner"
        description="Use a USB keyboard-wedge scanner (including 2D scanners) or the camera. The scan box stays ready for the next scan - no clicking needed between scans."
      />

      <div className="mb-4 flex gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-4 sm:overflow-visible xl:grid-cols-7" role="tablist" aria-label="Scan mode">
        {MODES.map((m) => {
          const allowed = !m.permission || permissions.includes(m.permission);
          const active = mode === m.value;
          return (
            <button key={m.value} type="button" role="tab" aria-selected={active} disabled={!allowed} title={!allowed ? 'Your role does not allow this mode' : m.label} onClick={() => chooseMode(m.value)}
              className={cn('flex shrink-0 items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-sm font-semibold transition-colors sm:shrink sm:px-3 sm:py-3', active ? 'border-ink bg-ink text-white' : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400', !allowed && 'cursor-not-allowed opacity-40')}>
              <m.icon className={cn('h-5 w-5 shrink-0', active ? 'text-white' : 'text-neutral-500')} />
              <span className="leading-tight">{m.short}<span className="block text-[10px] font-medium opacity-70">{m.value === 'LOOKUP' ? 'Check stock' : m.value === 'STOCK_IN' ? 'Receive goods' : m.value === 'STOCK_OUT' ? 'Remove stock' : m.value === 'PICKING' ? 'Verify items' : m.value === 'PACKING' ? 'Re-scan items' : m.value === 'STOCK_COUNT' ? 'Count stock' : 'Receive returns'}</span></span>
            </button>
          );
        })}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader className="pb-2.5">
              <CardTitle className="flex items-center gap-2"><modeDef.icon className="h-4 w-4" /> {modeDef.label}</CardTitle>
              <CardDescription>
                {mode === 'LOOKUP' && 'Scan any product label to see variant, stock and warehouse location.'}
                {mode === 'STOCK_IN' && 'Set the receipt details, then scan each product. Each scan adds the quantity to stock and writes a ledger entry.'}
                {mode === 'STOCK_OUT' && 'Set quantity and reason, then scan. Stock cannot go below reserved quantity.'}
                {mode === 'PICKING' && 'Select a reserved order, then scan each item. A wrong SKU is rejected in red.'}
                {mode === 'PACKING' && 'Select a picked order, then scan every item again to verify the box.'}
                {mode === 'STOCK_COUNT' && 'Select a draft count session, then scan each physical unit. Counts are not posted to stock until an administrator approves.'}
                {mode === 'RETURNS' && 'Select a return request, then scan the returned item. Stock is added only after inspection and approval.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {mode === 'STOCK_IN' ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Field label="Quantity / scan" htmlFor="scan-qty-in"><Input id="scan-qty-in" type="number" min={1} max={1000000} step={1} value={qtyIn} onChange={(e) => setQtyIn(e.target.value)} onKeyDown={configKeyDown} /></Field>
                  <Field label="Supplier" htmlFor="scan-supplier"><Select id="scan-supplier" value={supplierId} onChange={(e) => { setSupplierId(e.target.value); refocus(); }}><option value="">Not specified</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
                  <Field label="Purchase reference" htmlFor="scan-pref"><Input id="scan-pref" value={purchaseRef} onChange={(e) => setPurchaseRef(e.target.value)} onKeyDown={configKeyDown} placeholder="Invoice / GRN" /></Field>
                  <Field label="Received date" htmlFor="scan-date"><Input id="scan-date" type="date" value={stockInDate} onChange={(e) => setStockInDate(e.target.value)} onKeyDown={configKeyDown} /></Field>
                </div>
              ) : null}
              {mode === 'STOCK_OUT' ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Field label="Quantity / scan" htmlFor="scan-qty-out"><Input id="scan-qty-out" type="number" min={1} max={1000000} step={1} value={qtyOut} onChange={(e) => setQtyOut(e.target.value)} onKeyDown={configKeyDown} /></Field>
                  <Field label="Reason (required)" htmlFor="scan-reason" className="col-span-2"><Input id="scan-reason" value={stockOutReason} onChange={(e) => setStockOutReason(e.target.value)} onKeyDown={configKeyDown} placeholder="Damaged, sample, transfer…" /></Field>
                  <Field label="Reference" htmlFor="scan-ref"><Input id="scan-ref" value={stockOutRef} onChange={(e) => setStockOutRef(e.target.value)} onKeyDown={configKeyDown} placeholder="Optional" /></Field>
                </div>
              ) : null}

              {mode === 'PICKING' || mode === 'PACKING' ? (
                <div>
                  <Field label={mode === 'PICKING' ? 'Order to pick' : 'Order to pack'} htmlFor="scan-order" hint={queueLoading ? 'Loading queue…' : orders.length === 0 ? (mode === 'PICKING' ? 'No orders are waiting for picking. Reserve a NEW order on the Orders page first.' : 'No picked orders are waiting for packing.') : 'Queue refreshes each time you choose this mode.'}>
                    <Select id="scan-order" value={selectedOrderId} disabled={orders.length === 0} onChange={(e) => { setSelectedOrderId(e.target.value); resetScanState(); refocus(); }}>
                      <option value="">{orders.length === 0 ? 'No orders in queue' : 'Select an order…'}</option>
                      {orders.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.orderNumber} · {o.customer?.name ?? ''} · {mode === 'PICKING' ? (o.status === 'PICKED' ? 'picked – complete' : o.status) : (o.status === 'PACKED' ? 'packed – complete' : o.status)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  {activeOrder ? (
                    <div className="mt-3 rounded-xl border border-neutral-200 bg-neutral-50 p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
                        <span className="font-semibold text-ink">{activeOrder.orderNumber} · {activeOrder.channel?.name}</span>
                        <Badge variant={statusVariant(activeOrder.status)}>{activeOrder.status}</Badge>
                      </div>
                      <ul className="space-y-2">
                        {activeOrder.items.map((item) => {
                          const done = mode === 'PICKING' ? item.pickedQty : item.packedQty;
                          const complete = done >= item.quantity;
                          return (
                            <li key={item.id} className={cn('rounded-lg border px-3 py-2 text-sm', complete ? 'border-emerald-200 bg-emerald-50' : 'border-neutral-200 bg-white')}>
                              <div className="flex items-center justify-between gap-3">
                                <div className="min-w-0"><p className="truncate font-semibold"><Link href={`/products?search=${encodeURIComponent(item.productNameSnapshot)}`} className="hover:underline">{item.productNameSnapshot}</Link></p><p className="font-mono text-[11px] text-neutral-500"><Link href={`/inventory?search=${encodeURIComponent(item.skuSnapshot)}`} className="hover:underline">{item.skuSnapshot}</Link> · {item.variantLabelSnapshot}</p><p className="mt-1 inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900"><MapPin className="h-3 w-3" />{formatLocation(item.variant?.location) ?? 'Picking location not assigned'}</p></div>
                                <span className={cn('shrink-0 text-sm font-bold tabular-nums', complete ? 'text-emerald-700' : 'text-ink')}>{done}/{item.quantity} {complete ? '✓' : ''}</span>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {mode === 'STOCK_COUNT' ? (
                <div>
                  <Field label="Stock count session" htmlFor="scan-count" hint={counts.length === 0 ? 'No draft stock count exists. Create one on the Inventory page (Stock Counts section).' : 'Only DRAFT sessions are listed.'}>
                    <Select id="scan-count" value={selectedCountId} disabled={counts.length === 0} onChange={(e) => { setSelectedCountId(e.target.value); resetScanState(); refocus(); }}>
                      <option value="">{counts.length === 0 ? 'No draft count sessions' : 'Select a count session…'}</option>
                      {counts.map((c) => <option key={c.id} value={c.id}>{c.countNumber} · {c.warehouse.name} · {c._count.items} SKUs</option>)}
                    </Select>
                  </Field>
                  {selectedCountId ? <p className="mt-2 text-xs text-neutral-500">Each scan adds 1 to the counted quantity for that SKU. You can also enter counted quantities directly on the Inventory page.</p> : null}
                </div>
              ) : null}

              {mode === 'RETURNS' ? (
                <div>
                  <Field label="Return request" htmlFor="scan-return" hint={returns.length === 0 ? 'No returns are waiting for items. Create a return request on the Returns page.' : 'Only returns waiting for receipt are listed.'}>
                    <Select id="scan-return" value={selectedReturnId} disabled={returns.length === 0} onChange={(e) => { setSelectedReturnId(e.target.value); resetScanState(); refocus(); }}>
                      <option value="">{returns.length === 0 ? 'No returns waiting for receipt' : 'Select a return request…'}</option>
                      {returns.map((r) => <option key={r.id} value={r.id}>{r.returnNumber} · Order {r.order.orderNumber} · {r.order.customer?.name ?? ''} · {r.status}</option>)}
                    </Select>
                  </Field>
                  {activeReturn ? (
                    <div className="mt-3 rounded-xl border border-neutral-200 bg-neutral-50 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2 text-xs"><span className="font-semibold text-ink">{activeReturn.returnNumber} · Order {activeReturn.order.orderNumber}</span><Badge variant={statusVariant(activeReturn.status)}>{activeReturn.status}</Badge></div>
                      <ul className="space-y-2">
                        {activeReturn.items.map((item) => (
                          <li key={item.id} className="flex items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm">
                            <div className="min-w-0"><p className="truncate font-semibold"><ProductQuickView variantId={item.variant.id}><Link href={`/products?search=${encodeURIComponent(item.variant.product.name)}`} className="hover:underline">{item.variant.product.name}</Link></ProductQuickView></p><p className="font-mono text-[11px] text-neutral-500"><ProductQuickView variantId={item.variant.id}><Link href={`/inventory?search=${encodeURIComponent(item.variant.sku)}`} className="hover:underline">{item.variant.sku}</Link></ProductQuickView> · {item.variant.colour.name} / {item.variant.size.label}</p></div>
                            <span className="shrink-0 text-sm font-bold tabular-nums">{item.receivedQty}/{item.quantity}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {mode === 'LOOKUP' ? <p className="text-sm text-neutral-600">Scan a product label or type the SKU/barcode below and press Enter.</p> : null}
            </CardContent>
          </Card>

          <Card className="border-ink/20">
            <CardContent className="px-4 py-4">
              {queuedScans.length > 0 ? (
                <Alert variant="warning" className="mb-3" title="Scans waiting to send">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>{queuedScans.length} scan{queuedScans.length === 1 ? '' : 's'} saved on this device. They send automatically when the network returns.</span>
                    <Button type="button" size="sm" variant="secondary" loading={flushing} onClick={() => void flushQueuedScans()}>Send now</Button>
                  </div>
                </Alert>
              ) : null}
              <label htmlFor="scan-input" className="field-label">Scan barcode or enter SKU</label>
              <form onSubmit={(e) => { e.preventDefault(); void processCode(code); }} className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <ScanLine className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-neutral-500" />
                  <Input ref={inputRef} id="scan-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Scanner ready — scan now or type SKU / barcode and press Enter" className="h-12 pl-11 font-mono text-[15px] font-semibold uppercase placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:normal-case sm:h-14" autoComplete="off" autoCapitalize="characters" spellCheck={false} enterKeyHint="search" />
                </div>
                <div className="flex gap-2">
                  <Button type="submit" size="lg" loading={busy} className="h-12 flex-1 sm:h-14 sm:flex-none"><ScanLine /> {busy ? 'Processing' : 'Submit scan'}</Button>
                  <Button type="button" size="lg" variant="secondary" className="h-12 w-12 shrink-0 px-0 sm:h-14 sm:w-auto sm:px-4" onClick={() => { setCameraOpen(true); }} aria-label="Open camera scanner"><Camera /></Button>
                </div>
              </form>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-500">
                <span className="inline-flex items-center gap-1.5">{busy ? <Spinner className="h-3.5 w-3.5" /> : <span className="h-2 w-2 rounded-full bg-emerald-500" />}{busy ? 'Processing scan…' : 'Ready for next scan'}</span>
                {lastScanned ? <span>Last scanned: <span className="font-mono font-semibold text-neutral-700">{lastScanned}</span></span> : null}
                <span>{scanCount} processed this session</span>
                {queuedScans.length > 0 ? <span className="font-semibold text-amber-800">{queuedScans.length} waiting to send</span> : null}
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-neutral-500">USB scanner tip: keep this box focused. A scanner sends the code and Enter automatically. Duplicate scans of the same code within 0.25 seconds are ignored.</p>
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0">
          <Card className="lg:sticky lg:top-20">
            <CardHeader className="pb-2.5">
              <CardTitle>Scan result</CardTitle>
              <CardDescription>{feedback ? `Processed at ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : 'The identified product and live stock appear here.'}</CardDescription>
            </CardHeader>
            <CardContent>
              {!feedback ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-neutral-300 bg-neutral-50/60 px-5 py-10 text-center">
                  <ScanLine className="h-8 w-8 text-neutral-300" />
                  <p className="text-sm font-semibold text-neutral-700">Waiting for a scan</p>
                  <p className="max-w-xs text-xs text-neutral-500">Scan a product barcode with the USB scanner or camera, or type a SKU and press Enter.</p>
                </div>
              ) : feedback.tone === 'error' ? (
                <div role="alert" className="rounded-xl border-2 border-red-500 bg-red-50 px-4 py-4 text-red-900">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-red-600" />
                    <div className="min-w-0">
                      <p className="text-base font-bold uppercase tracking-wide text-red-700">{feedback.title}</p>
                      <p className="mt-1 text-sm break-words">{feedback.message}</p>
                      {lastScanned ? <p className="mt-2 font-mono text-xs text-red-700">Scanned code: {lastScanned}</p> : null}
                      {feedback.code === 'WRONG_SKU' ? <p className="mt-2 text-xs font-medium">Do not pack this item. Put it aside and scan the correct SKU shown in the order list.</p> : null}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-900">
                  <div className="flex items-start gap-2.5"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" /><div className="min-w-0"><p className="text-sm font-bold">{feedback.title}</p><p className="mt-0.5 text-sm break-words">{feedback.message}</p></div></div>
                </div>
              )}

              {variant ? (
                <div className="mt-4">
                  <div className="flex gap-4">
                    <div className="flex h-[104px] w-[104px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-neutral-200 bg-neutral-100">
                      {variant.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={variant.imageUrl} alt={variant.productName} className="h-full w-full object-cover" loading="lazy" decoding="async" />
                      ) : <Package className="h-9 w-9 text-neutral-300" />}
                    </div>
                    <div className="min-w-0 flex-1">
                                             <p className="text-base font-bold leading-tight text-ink"><ProductQuickView variantId={variant.id}><Link href={`/products/${variant.productId}`} className="hover:underline">{variant.productName}</Link></ProductQuickView></p>
                       <p className="mt-1 font-mono text-xs font-semibold text-neutral-700"><ProductQuickView variantId={variant.id}><Link href={`/variants/${variant.id}`} className="hover:underline">{variant.sku}</Link></ProductQuickView></p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <Badge variant="neutral">{variant.category}</Badge>
                        <Badge variant={variant.available <= 0 ? 'danger' : variant.available <= variant.reorderLevel ? 'warning' : 'success'}>{variant.available <= 0 ? 'Out of stock' : variant.available <= variant.reorderLevel ? 'Low stock' : 'In stock'}</Badge>
                      </div>
                      <p className="mt-2 text-sm font-semibold">{formatCurrency(variant.sellingPrice)}</p>
                    </div>
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 text-sm">
                    <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Barcode</dt><dd className="mt-0.5 break-all font-mono text-xs font-semibold">{variant.barcodeValue}</dd></div>
                    <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Colour</dt><dd className="mt-0.5 font-medium">{variant.colour}</dd></div>
                    <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Size</dt><dd className="mt-0.5 font-medium">{variant.size}</dd></div>
                    <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Picking location</dt><dd className="mt-0.5 flex items-center gap-1 font-medium"><MapPin className="h-3.5 w-3.5 text-neutral-400" />{variant.location ?? 'Not assigned'}</dd></div>
                  </dl>

                  <div className="mt-3 grid grid-cols-3 gap-2.5">
                    <div className="rounded-xl border border-neutral-200 bg-white p-3"><p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Current stock</p><p className="mt-1 text-2xl font-bold tabular-nums">{variant.onHand}</p><p className="text-[11px] text-neutral-500">Physical on hand</p></div>
                    <div className="rounded-xl border border-neutral-200 bg-white p-3"><p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Reserved</p><p className="mt-1 text-2xl font-bold tabular-nums">{variant.reserved}</p><p className="text-[11px] text-neutral-500">Held for orders</p></div>
                    <div className="rounded-xl border border-ink bg-ink p-3 text-white"><p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-300">Available</p><p className="mt-1 text-2xl font-bold tabular-nums">{variant.available}</p><p className="text-[11px] text-neutral-400">On hand − reserved</p></div>
                  </div>
                  <p className="mt-2 text-[11px] text-neutral-500">Reorder level: {variant.reorderLevel} · Design {variant.designCode}</p>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>
      </div>

      {cameraOpen ? <CameraScannerDialog open onClose={() => { setCameraOpen(false); cameraOpenRef.current = false; refocus(); }} onDetected={onCameraDetected} busy={busy} /> : null}
    </div>
  );
}
