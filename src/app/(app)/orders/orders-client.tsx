'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Ban, CheckCircle2, Eye, FileText, PackageCheck, Plus, Truck, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Select } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader, Spinner } from '@/components/ui/feedback';
import { FilterBar, SearchInput } from '@/components/ui/filters';
import { useToast } from '@/components/ui/toast';
import { apiFetch, ClientApiError } from '@/lib/client';
import { EMAIL_ERROR, INDIAN_MOBILE_ERROR, isValidEmail, isValidIndianMobile, isValidPinCode } from '@/lib/validation';
import { ProductQuickView } from '@/components/product-quick-view';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useSortable } from '@/lib/use-sortable';
import { useSortHeader, useFilterHeader } from '@/components/ui/table-sort';
import { SALES_MONEY_KINDS, SALES_MONEY_LABEL, salesMoneySummary } from '@/lib/account-math';

interface OrderItemRow { id: string; skuSnapshot: string; productNameSnapshot: string; variantLabelSnapshot: string; quantity: number; pickedQty: number; packedQty: number; unitPrice: number; lineTotal: number; variant: { id: string; sku: string; product: { id: string; name: string; designCode: string }; colour: { name: string }; size: { label: string } } }
interface ShipmentRow { id: string; courier: string; awbNumber: string; trackingStatus: string; createdAt: string; labelFileName: string | null; labelSizeBytes: number | null; labelUploadedAt: string | null }
interface OrderRow {
  id: string; orderNumber: string; externalOrderId: string | null; channel: { id: string; code: string; name: string };
  customer: { id: string; name: string; phone: string; email: string | null; addressLine1: string; addressLine2: string | null; city: string; state: string; pincode: string; country: string };
  orderDate: string; status: string; paymentStatus: string; paymentMethod: string | null; subtotal: number; shippingCharges: number; discount: number; totalAmount: number;
  courier: string | null; awbNumber: string | null; trackingStatus: string | null; notes: string | null; packedAt: string | null; dispatchedAt: string | null; createdAt: string;
  createdBy: { id: string; name: string } | null; packedBy: { id: string; name: string } | null; items: OrderItemRow[]; shipments: ShipmentRow[];
}
interface ChannelOpt { id: string; code: string; name: string; requiresExternalId: boolean }
interface VariantOpt { id: string; sku: string; sellingPrice: number; available: number; label: string }
interface Perms { write: boolean; reserve: boolean; pick: boolean; pack: boolean; dispatch: boolean; cancel: boolean; money: boolean }
interface BankOpt { id: string; bankName: string; accountNumber: string; isPrimary: boolean }
interface OrderMoneyRow { id: string; kind: string; amount: number; bankAccountId: string | null; bankAccountName: string | null; transactionId: string | null; occurredOn: string; notes: string | null }
interface Filters { search: string; status: string; channelId: string; from: string; to: string }
interface ListData { items: OrderRow[]; total: number; page: number; pageSize: number; filters: Filters }

const OrdersImportDialog = dynamic(() => import('./orders-import-dialog').then((m) => m.OrdersImportDialog));

const STATUSES = ['NEW', 'CONFIRMED', 'PICKING', 'PICKED', 'PACKING', 'PACKED', 'SHIPPED', 'DELIVERED', 'CANCELLED'];
const FLOW = ['NEW', 'CONFIRMED', 'PICKING', 'PICKED', 'PACKING', 'PACKED', 'SHIPPED', 'DELIVERED'];

export function OrdersClient({ initial, channels, bankAccounts, perms, initialOrderId = '' }: { initial: ListData; channels: ChannelOpt[]; bankAccounts: BankOpt[]; perms: Perms; initialOrderId?: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [filters, setFilters] = React.useState<Filters>(initial.filters);
  const [detailId, setDetailId] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<OrderRow | null>(null);
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [newOpen, setNewOpen] = React.useState(false);
  const [importOpen, setImportOpen] = React.useState(false);

  function navigate(page = 1, f: Filters = filters) {
    const params = new URLSearchParams();
    (Object.keys(f) as (keyof Filters)[]).forEach((k) => { if (f[k]) params.set(k, f[k]); });
    if (page > 1) params.set('page', String(page));
    router.push(`/orders${params.toString() ? `?${params.toString()}` : ''}`);
  }

  async function openOrder(id: string) {
    setDetailId(id); setDetail(initial.items.find((o) => o.id === id) ?? null); setDetailLoading(true);
    try {
      const res = await apiFetch<{ order: OrderRow }>(`/api/orders/${id}`);
      setDetail(res.order);
    } catch (err) { toast(err instanceof Error ? err.message : 'Could not load order.', 'error'); setDetailId(null); } finally { setDetailLoading(false); }
  }

  const initialOpenRef = React.useRef(false);
  React.useEffect(() => {
    if (initialOpenRef.current || !initialOrderId) return;
    initialOpenRef.current = true;
    void openOrder(initialOrderId);
    // Open the linked order once when the page loads with ?id=.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialOrderId]);

  const pages = Math.max(1, Math.ceil(initial.total / initial.pageSize));
  const [colFilters, setColFilters] = React.useState<Record<string, string>>({});
  const { sortKey: ordSortKey, sortDir: ordSortDir, toggle: ordToggle, sorted: sortedOrders } = useSortable(initial.items, 'orderNumber', 'desc');
  const displayOrders = sortedOrders.filter((o) => {
    const get = (k: string) => (colFilters[k] ?? '').trim().toLowerCase();
    if (get('order') && !`${o.orderNumber} ${o.externalOrderId ?? ''} ${o.channel.name}`.toLowerCase().includes(get('order'))) return false;
    if (get('customer') && !`${o.customer.name} ${o.customer.phone} ${o.customer.city}`.toLowerCase().includes(get('customer'))) return false;
    if (get('items') && !o.items.map((i) => `${i.skuSnapshot} ${i.productNameSnapshot}`).join(' ').toLowerCase().includes(get('items'))) return false;
    if (get('total') && !String(o.totalAmount).includes(get('total'))) return false;
    if (get('payment') && !o.paymentStatus.toLowerCase().includes(get('payment'))) return false;
    if (get('status') && !o.status.toLowerCase().includes(get('status'))) return false;
    if (get('courier') && !`${o.courier ?? ''} ${o.awbNumber ?? ''}`.toLowerCase().includes(get('courier'))) return false;
    return true;
  });

  const SortTh = useSortHeader(ordSortKey, ordSortDir, ordToggle);
  const FilterTh = useFilterHeader(colFilters, setColFilters);

  return (
    <div>
      <PageHeader
        title="Orders"
        description="Website and marketplace orders. Reserve stock, then pick and pack with barcode verification."
        actions={
          <>
            {perms.write ? <Button variant="secondary" onClick={() => setImportOpen(true)}><Upload /> Import CSV / Excel</Button> : null}
            {perms.write ? <Button onClick={() => setNewOpen(true)}><Plus /> New order</Button> : null}
          </>
        }
      />

      <FilterBar onSubmit={(e) => { e.preventDefault(); navigate(1); }}>
        <SearchInput value={filters.search} onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))} placeholder="Order no, marketplace order ID, AWB, customer name or phone" aria-label="Search orders" />
        <Select value={filters.status} onChange={(e) => { const f = { ...filters, status: e.target.value }; setFilters(f); navigate(1, f); }} className="w-[150px]" aria-label="Filter by status">
          <option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </Select>
        <Select value={filters.channelId} onChange={(e) => { const f = { ...filters, channelId: e.target.value }; setFilters(f); navigate(1, f); }} className="w-[150px]" aria-label="Filter by channel">
          <option value="">All channels</option>{channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Field label="From" htmlFor="ord-from" className="w-[150px]"><Input id="ord-from" type="date" value={filters.from} onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))} /></Field>
        <Field label="To" htmlFor="ord-to" className="w-[150px]"><Input id="ord-to" type="date" value={filters.to} onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))} /></Field>
        <Button type="submit" variant="secondary">Apply</Button>
        {Object.values(filters).some(Boolean) ? <Button type="button" variant="ghost" onClick={() => { const f = { search: '', status: '', channelId: '', from: '', to: '' }; setFilters(f); navigate(1, f); }}>Clear</Button> : null}
      </FilterBar>

      <div className="table-wrap">
        {initial.items.length === 0 ? (
          <EmptyState icon={PackageCheck} title="No orders found" description={Object.values(filters).some(Boolean) ? 'Try different filters or clear the search.' : 'Create a manual order, import a marketplace CSV, or connect the website webhook.'} action={perms.write ? <Button onClick={() => setNewOpen(true)}><Plus /> New order</Button> : undefined} />
        ) : (
          <table className="data-table">
            <thead>
              <tr><SortTh k="orderNumber" label="Order" /><SortTh k="customer.name" label="Customer" /><th>Items</th><SortTh k="totalAmount" label="Total" className="text-right" /><SortTh k="paymentStatus" label="Payment" /><SortTh k="status" label="Status" /><SortTh k="awbNumber" label="Courier / AWB" /><th className="text-right">Action</th></tr>
              <tr><FilterTh k="order" placeholder="Order" /><FilterTh k="customer" placeholder="Customer" /><FilterTh k="items" placeholder="Items" /><FilterTh k="total" placeholder="Total" /><FilterTh k="payment" placeholder="Payment" /><FilterTh k="status" placeholder="Status" /><FilterTh k="courier" placeholder="Courier" /><th></th></tr>
            </thead>
            <tbody>
              {displayOrders.map((o) => (
                <tr key={o.id}>
                  <td><p className="font-mono text-xs font-bold text-ink">{o.orderNumber}</p><p className="mt-0.5 text-xs text-neutral-500">{o.channel.name}{o.externalOrderId ? ` · ${o.externalOrderId}` : ''}</p><p className="text-[11px] text-neutral-400">{formatDate(o.orderDate, true)}</p></td>
                  <td><p className="font-semibold">{o.customer.name}</p><p className="text-xs text-neutral-500">{o.customer.phone} · {o.customer.city}</p></td>
                  <td className="max-w-[260px]"><p className="text-xs font-semibold">{o.items.reduce((s, i) => s + i.quantity, 0)} unit(s) · {o.items.length} line(s)</p><p className="truncate text-xs text-neutral-500">{o.items.map((i) => `${i.skuSnapshot} × ${i.quantity}`).join(', ')}</p></td>
                  <td className="text-right font-semibold tabular-nums">{formatCurrency(o.totalAmount)}</td>
                  <td><Badge variant={statusVariant(o.paymentStatus)}>{o.paymentStatus}</Badge></td>
                  <td><Badge variant={statusVariant(o.status)}>{o.status}</Badge></td>
                  <td className="text-xs">{o.awbNumber ? <><span className="font-semibold">{o.courier}</span><br /><span className="font-mono">{o.awbNumber}</span></> : <span className="text-neutral-400">Not dispatched</span>}</td>
                  <td className="text-right"><Button size="sm" variant="secondary" onClick={() => openOrder(o.id)}><Eye /> View</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-neutral-500">
        <span>Showing {initial.items.length === 0 ? 0 : (initial.page - 1) * initial.pageSize + 1}–{Math.min(initial.page * initial.pageSize, initial.total)} of {initial.total} orders</span>
        <div className="flex items-center gap-2"><Button size="sm" variant="secondary" disabled={initial.page <= 1} onClick={() => navigate(initial.page - 1)}>Previous</Button><span className="text-xs">Page {initial.page} of {pages}</span><Button size="sm" variant="secondary" disabled={initial.page >= pages} onClick={() => navigate(initial.page + 1)}>Next</Button></div>
      </div>

      {detailId ? (
        <OrderDetailDialog
          order={detail} loading={detailLoading} perms={perms} bankAccounts={bankAccounts}
          onClose={() => { setDetailId(null); setDetail(null); }}
          onUpdated={(order, message) => { setDetail(order); if (message) toast(message, 'success'); router.refresh(); }}
        />
      ) : null}
      {newOpen ? <NewOrderDialog channels={channels} canReserve={perms.reserve} onClose={() => setNewOpen(false)} onCreated={(msg) => { toast(msg, 'success'); setNewOpen(false); router.refresh(); }} /> : null}
      <OrdersImportDialog open={importOpen} onClose={() => setImportOpen(false)} onImported={() => router.refresh()} />
    </div>
  );
}

function OrderDetailDialog({ order, loading, perms, bankAccounts, onClose, onUpdated }: { order: OrderRow | null; loading: boolean; perms: Perms; bankAccounts: BankOpt[]; onClose: () => void; onUpdated: (order: OrderRow, message?: string) => void }) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [courier, setCourier] = React.useState(order?.courier ?? order?.shipments[0]?.courier ?? '');
  const [awb, setAwb] = React.useState(order?.awbNumber ?? order?.shipments[0]?.awbNumber ?? '');
  const [confirmCancel, setConfirmCancel] = React.useState(false);
  const [cancelReason, setCancelReason] = React.useState('');
  // Sales money: order income, courier fees and refunds (Accounts)
  const [moneyRows, setMoneyRows] = React.useState<OrderMoneyRow[]>([]);
  const [moneyKind, setMoneyKind] = React.useState('INCOME');
  const [moneyAmount, setMoneyAmount] = React.useState(order ? String(order.totalAmount) : '');
  const [moneyBank, setMoneyBank] = React.useState(bankAccounts.find((b) => b.isPrimary)?.id ?? '');
  const [moneyTxn, setMoneyTxn] = React.useState('');
  const [moneyDate, setMoneyDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [moneyNotes, setMoneyNotes] = React.useState('');
  const [moneyError, setMoneyError] = React.useState('');
  const [moneyBusy, setMoneyBusy] = React.useState(false);
  const moneyTotals = React.useMemo(() => salesMoneySummary(moneyRows), [moneyRows]);
  const orderId = order?.id;

  const loadMoney = React.useCallback(async () => {
    if (!perms.money || !orderId) return;
    try {
      const res = await apiFetch<{ items: OrderMoneyRow[] }>(`/api/orders/${orderId}/money`);
      setMoneyRows(res.items);
    } catch { /* The section stays empty if the list cannot load. */ }
  }, [perms.money, orderId]);

  React.useEffect(() => {
    setError(''); setMessage(''); setConfirmCancel(false);
    setCourier(order?.courier ?? order?.shipments[0]?.courier ?? '');
    setAwb(order?.awbNumber ?? order?.shipments[0]?.awbNumber ?? '');
    setMoneyRows([]); setMoneyError(''); setMoneyKind('INCOME');
    setMoneyAmount(order ? String(order.totalAmount) : ''); setMoneyTxn(''); setMoneyNotes('');
    setMoneyDate(new Date().toISOString().slice(0, 10));
    // Form fields reset only when a different order is shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.id]);

  React.useEffect(() => { void loadMoney(); }, [loadMoney]);

  async function recordMoney(e: React.FormEvent) {
    e.preventDefault(); if (!order) return;
    setMoneyError(''); setMoneyBusy(true);
    try {
      await apiFetch(`/api/orders/${order.id}/money`, {
        method: 'POST',
        json: { kind: moneyKind, amount: Number(moneyAmount), bankAccountId: moneyBank || null, transactionId: moneyTxn.trim() || null, occurredOn: moneyDate || null, notes: moneyNotes || null },
      });
      toast(`${SALES_MONEY_LABEL[moneyKind] ?? 'Money'} recorded in Accounts.`, 'success');
      setMoneyTxn(''); setMoneyNotes('');
      if (moneyKind === 'INCOME') setMoneyAmount('');
      await loadMoney(); router.refresh();
    } catch (err) { setMoneyError(err instanceof Error ? err.message : 'Could not record money.'); } finally { setMoneyBusy(false); }
  }

  async function removeMoney(id: string) {
    setMoneyError('');
    try {
      await apiFetch(`/api/order-money/${id}`, { method: 'DELETE' });
      toast('Money entry removed.', 'success');
      await loadMoney(); router.refresh();
    } catch (err) { setMoneyError(err instanceof Error ? err.message : 'Could not remove money entry.'); }
  }

  if (!order) {
    return (
      <Dialog open onClose={onClose} title="Order details" size="lg">
        {loading ? <div className="flex items-center justify-center gap-2 py-10 text-sm text-neutral-500"><Spinner /> Loading order…</div> : <Alert variant="error">Order could not be loaded.</Alert>}
      </Dialog>
    );
  }

  async function run(action: 'reserve' | 'cancel' | 'deliver') {
    setBusy(action); setError(''); setMessage('');
    try {
      const res = await apiFetch<{ order: OrderRow; message: string }>(`/api/orders/${order!.id}/${action}`, { method: 'POST', json: action === 'cancel' ? { reason: cancelReason || undefined } : {} });
      setConfirmCancel(false);
      onUpdated(res.order, res.message);
      setMessage(res.message);
    } catch (err) { setError(err instanceof Error ? err.message : 'Action failed.'); toast(err instanceof Error ? err.message : 'Action failed.', 'error'); } finally { setBusy(null); }
  }

  async function dispatch(e: React.FormEvent) {
    e.preventDefault(); setError(''); setMessage('');
    setBusy('dispatch');
    try {
      const res = await apiFetch<{ order: OrderRow; message: string }>(`/api/orders/${order!.id}/dispatch`, { method: 'POST', json: { courier, awbNumber: awb } });
      onUpdated(res.order, res.message);
      setMessage(res.message);
    } catch (err) { setError(err instanceof Error ? err.message : 'Dispatch failed.'); toast(err instanceof Error ? err.message : 'Dispatch failed.', 'error'); } finally { setBusy(null); }
  }

  const flowIndex = FLOW.indexOf(order.status);
  const openPickUrl = `/picking?order=${order.id}`;

  return (
    <Dialog open onClose={onClose} title={`Order ${order.orderNumber}`} description={`${order.channel.name}${order.externalOrderId ? ` · ${order.externalOrderId}` : ''} · ${formatDate(order.orderDate, true)}`} size="xl"
      footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      <div className="space-y-4">
        {loading ? <div className="flex items-center gap-2 text-xs text-neutral-500"><Spinner className="h-4 w-4" /> Refreshing latest order state…</div> : null}
        {error ? <Alert variant="error">{error}</Alert> : null}
        {message ? <Alert variant="success">{message}</Alert> : null}

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={statusVariant(order.status)}>{order.status}</Badge>
          <Badge variant={statusVariant(order.paymentStatus)}>{order.paymentStatus}</Badge>
          {order.paymentMethod ? <Badge variant="outline">{order.paymentMethod}</Badge> : null}
          {order.awbNumber ? <Badge variant="outline">{order.courier} · {order.awbNumber}</Badge> : null}
        </div>

        {order.status === 'CANCELLED' ? (
          <Alert variant="error" title="Order cancelled">Cancelled orders cannot be reserved, picked or dispatched. Any reserved stock was released back to available stock.</Alert>
        ) : (
          <ol className="flex flex-wrap gap-1.5">
            {FLOW.map((step, i) => (
              <li key={step} className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${i < flowIndex ? 'bg-neutral-900 text-white' : i === flowIndex ? 'bg-neutral-900 text-white ring-2 ring-neutral-900 ring-offset-2' : 'bg-neutral-100 text-neutral-400'}`}>
                {i < flowIndex ? <CheckCircle2 className="h-3 w-3" /> : null}{step}
              </li>
            ))}
          </ol>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-neutral-200 p-4">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Customer &amp; shipping address</p>
            <p className="text-sm font-semibold">{order.customer.name}</p>
            <p className="text-sm text-neutral-600">{order.customer.addressLine1}{order.customer.addressLine2 ? `, ${order.customer.addressLine2}` : ''}</p>
            <p className="text-sm text-neutral-600">{order.customer.city}, {order.customer.state} - {order.customer.pincode}, {order.customer.country}</p>
            <p className="mt-1 text-sm text-neutral-600">Phone: {order.customer.phone}{order.customer.email ? ` · ${order.customer.email}` : ''}</p>
          </div>
          <div className="rounded-xl border border-neutral-200 p-4">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Order summary</p>
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between"><dt className="text-neutral-500">Subtotal</dt><dd className="tabular-nums">{formatCurrency(order.subtotal)}</dd></div>
              <div className="flex justify-between"><dt className="text-neutral-500">Shipping</dt><dd className="tabular-nums">{formatCurrency(order.shippingCharges)}</dd></div>
              <div className="flex justify-between"><dt className="text-neutral-500">Discount</dt><dd className="tabular-nums">− {formatCurrency(order.discount)}</dd></div>
              <div className="flex justify-between border-t border-neutral-200 pt-1.5 font-bold"><dt>Total</dt><dd className="tabular-nums">{formatCurrency(order.totalAmount)}</dd></div>
            </dl>
            <p className="mt-2 text-xs text-neutral-500">Created by {order.createdBy?.name ?? 'Website / import'}{order.packedBy ? ` · Packed by ${order.packedBy.name}` : ''}{order.packedAt ? ` at ${formatDate(order.packedAt, true)}` : ''}</p>
            {order.notes ? <p className="mt-1.5 text-xs text-neutral-600">Notes: {order.notes}</p> : null}
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-neutral-200">
          <table className="data-table">
            <thead><tr><th>SKU / Product</th><th>Variant</th><th className="text-right">Qty</th><th className="text-right">Picked</th><th className="text-right">Packed</th><th className="text-right">Unit price</th><th className="text-right">Line total</th></tr></thead>
            <tbody>
              {order.items.map((i) => (
                <tr key={i.id}>
                                     <td><ProductQuickView variantId={i.variant.id}><Link href={`/variants/${i.variant.id}`} className="font-mono text-xs font-bold hover:underline">{i.skuSnapshot}</Link></ProductQuickView><p className="text-sm"><ProductQuickView variantId={i.variant.id}><Link href={`/products/${i.variant.product.id}`} className="hover:underline">{i.productNameSnapshot}</Link></ProductQuickView></p></td>
                  <td className="whitespace-nowrap text-sm">{i.variantLabelSnapshot}</td>
                  <td className="text-right font-semibold tabular-nums">{i.quantity}</td>
                  <td className={`text-right tabular-nums ${i.pickedQty >= i.quantity ? 'font-semibold text-emerald-700' : 'text-neutral-600'}`}>{i.pickedQty}/{i.quantity}</td>
                  <td className={`text-right tabular-nums ${i.packedQty >= i.quantity ? 'font-semibold text-emerald-700' : 'text-neutral-600'}`}>{i.packedQty}/{i.quantity}</td>
                  <td className="text-right tabular-nums">{formatCurrency(i.unitPrice)}</td>
                  <td className="text-right font-semibold tabular-nums">{formatCurrency(i.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {order.status === 'NEW' && perms.reserve ? <Button loading={busy === 'reserve'} disabled={Boolean(busy)} onClick={() => run('reserve')}><CheckCircle2 /> Reserve stock ({order.items.reduce((s, i) => s + i.quantity, 0)} units)</Button> : null}
          {order.status === 'NEW' && !perms.reserve ? <p className="text-sm text-neutral-500">This order is waiting for stock reservation by a manager or permitted user.</p> : null}
          {['CONFIRMED', 'PICKING'].includes(order.status) && perms.pick ? <Button onClick={() => { onClose(); router.push(openPickUrl); }}><PackageCheck /> Open picking</Button> : null}
          {['PICKED', 'PACKING'].includes(order.status) && perms.pack ? <Button onClick={() => { onClose(); router.push(`${openPickUrl}&tab=packing`); }}><PackageCheck /> Open packing</Button> : null}
          {['CONFIRMED', 'PICKING', 'PICKED', 'PACKING', 'PACKED', 'SHIPPED', 'DELIVERED'].includes(order.status) ? (
            <a href={`/api/orders/${order.id}/packing-slip`} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-lg border border-neutral-300 bg-white px-4 text-sm font-semibold text-ink hover:bg-neutral-100"><FileText className="h-4 w-4" /> Packing slip PDF</a>
          ) : null}
          <a href={`/api/orders/${order.id}/invoice`} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-lg border border-neutral-300 bg-white px-4 text-sm font-semibold text-ink hover:bg-neutral-100"><FileText className="h-4 w-4" /> GST invoice PDF</a>
          <a href={`https://wa.me/${order.customer.phone.replace(/\D/g, '')}?text=${encodeURIComponent(`Hello ${order.customer.name}, your order ${order.orderNumber} is ${order.status}.${order.awbNumber ? ` Tracking: ${order.awbNumber}.` : ''}`)}`} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-lg border border-neutral-300 bg-white px-4 text-sm font-semibold text-ink hover:bg-neutral-100">WhatsApp customer</a>
          {['SHIPPED', 'DELIVERED'].includes(order.status) ? <Link href="/shipping" className="inline-flex h-10 items-center gap-2 rounded-lg border border-neutral-300 bg-white px-4 text-sm font-semibold text-ink hover:bg-neutral-100"><Truck className="h-4 w-4" /> Shipping labels</Link> : null}
          {order.status === 'SHIPPED' && perms.dispatch ? <Button variant="secondary" loading={busy === 'deliver'} disabled={Boolean(busy)} onClick={() => run('deliver')}><CheckCircle2 /> Mark delivered</Button> : null}
        </div>

        {order.status === 'PACKED' && perms.dispatch ? (
          <form onSubmit={dispatch} className="rounded-xl border border-neutral-200 bg-neutral-50 p-4">
            <p className="text-sm font-semibold">Dispatch this order</p>
            <p className="mt-0.5 text-xs text-neutral-500">Enter the real courier name and AWB / tracking number from the courier. The app never generates an AWB. Dispatch reduces on-hand and reserved stock and records a SALE movement.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <Field label="Courier" htmlFor="dispatch-courier"><Input id="dispatch-courier" required value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="Delhivery, Blue Dart, India Post…" /></Field>
              <Field label="AWB / tracking number" htmlFor="dispatch-awb"><Input id="dispatch-awb" required value={awb} onChange={(e) => setAwb(e.target.value)} placeholder="From courier manifest" className="font-mono" /></Field>
              <Button type="submit" loading={busy === 'dispatch'} disabled={Boolean(busy)}><Truck /> Dispatch order</Button>
            </div>
          </form>
        ) : null}
        {order.status === 'PACKED' && !perms.dispatch ? <p className="text-sm text-neutral-500">Packing is complete. A manager or administrator must dispatch the order.</p> : null}

        {order.shipments.length > 0 ? (
          <div className="rounded-xl border border-neutral-200 p-4">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Shipments</p>
            <ul className="space-y-1.5 text-sm">
              {order.shipments.map((s) => <li key={s.id} className="flex flex-wrap items-center justify-between gap-2"><span><strong>{s.courier}</strong> · <span className="font-mono text-xs">{s.awbNumber}</span> · {s.trackingStatus}</span><span className="text-xs text-neutral-500">{s.labelFileName ? `Label uploaded: ${s.labelFileName}` : 'No uploaded courier PDF'}</span></li>)}
            </ul>
          </div>
        ) : null}

        {perms.money ? (
          <div className="rounded-xl border border-neutral-200 p-4">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Sales money (Accounts)</p>
            <p className="text-xs text-neutral-500">Record the money this order brings in and the money it costs: order income, courier fee and refunds. Linked bank accounts include these in their balance.</p>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              <span className="rounded-md bg-neutral-100 px-2.5 py-1">Income <strong className="tabular-nums text-emerald-700">{formatCurrency(moneyTotals.income)}</strong></span>
              <span className="rounded-md bg-neutral-100 px-2.5 py-1">Courier fees <strong className="tabular-nums text-red-700">{formatCurrency(moneyTotals.courierFees)}</strong></span>
              <span className="rounded-md bg-neutral-100 px-2.5 py-1">Refunds <strong className="tabular-nums text-red-700">{formatCurrency(moneyTotals.refunds)}</strong></span>
              <span className="rounded-md bg-neutral-100 px-2.5 py-1">Net <strong className={`tabular-nums ${moneyTotals.net < 0 ? 'text-red-700' : 'text-ink'}`}>{formatCurrency(moneyTotals.net)}</strong></span>
            </div>
            {moneyRows.length > 0 ? (
              <ul className="mt-3 space-y-1.5 text-sm">
                {moneyRows.map((m) => {
                  const isIncome = m.kind === 'INCOME';
                  return (
                    <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-neutral-50 px-3 py-2">
                      <span>
                        <strong>{SALES_MONEY_LABEL[m.kind] ?? m.kind}</strong> · <span className={`tabular-nums ${isIncome ? 'text-emerald-700' : 'text-red-700'}`}>{isIncome ? '+' : '−'}{formatCurrency(m.amount)}</span>
                        <span className="block text-xs text-neutral-500">{new Date(m.occurredOn).toLocaleDateString('en-IN')} · {m.bankAccountName ?? 'Cash / not linked'}{m.transactionId ? ` · ${m.transactionId}` : ''}{m.notes ? ` · ${m.notes}` : ''}</span>
                      </span>
                      <Button type="button" size="sm" variant="ghost" onClick={() => removeMoney(m.id)} aria-label="Remove money entry"><Ban className="h-4 w-4 text-red-600" /></Button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {moneyError ? <div className="mt-3"><Alert variant="error">{moneyError}</Alert></div> : null}
            <form onSubmit={recordMoney} className="mt-3 grid gap-3 rounded-lg border border-neutral-200 bg-neutral-50 p-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Money type" htmlFor="om-kind">
                <Select id="om-kind" value={moneyKind} onChange={(e) => { const k = e.target.value; setMoneyKind(k); setMoneyAmount(k === 'COURIER_FEE' ? '' : String(order.totalAmount)); }}>
                  {SALES_MONEY_KINDS.map((k) => <option key={k} value={k}>{SALES_MONEY_LABEL[k]}</option>)}
                </Select>
              </Field>
              <Field label="Amount (Rs.)" htmlFor="om-amount"><Input id="om-amount" type="number" step="0.01" min="0" required value={moneyAmount} onChange={(e) => setMoneyAmount(e.target.value)} /></Field>
              <Field label="Bank account" htmlFor="om-bank">
                <Select id="om-bank" value={moneyBank} onChange={(e) => setMoneyBank(e.target.value)}>
                  <option value="">Cash / not linked</option>
                  {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName} · {b.accountNumber}</option>)}
                </Select>
              </Field>
              <Field label="Date" htmlFor="om-date"><Input id="om-date" type="date" value={moneyDate} onChange={(e) => setMoneyDate(e.target.value)} /></Field>
              <Field label="Transaction ID" htmlFor="om-txn"><Input id="om-txn" value={moneyTxn} onChange={(e) => setMoneyTxn(e.target.value)} placeholder="Bank ref / UPI txn id" /></Field>
              <Field label="Notes" htmlFor="om-notes"><Input id="om-notes" value={moneyNotes} onChange={(e) => setMoneyNotes(e.target.value)} placeholder="Optional" /></Field>
              <div className="sm:col-span-2 lg:col-span-3 lg:flex lg:justify-end"><Button type="submit" loading={moneyBusy}>{moneyKind === 'INCOME' ? 'Record income' : moneyKind === 'COURIER_FEE' ? 'Record courier fee' : 'Record refund'}</Button></div>
            </form>
          </div>
        ) : null}

        {perms.cancel && !['SHIPPED', 'DELIVERED', 'CANCELLED'].includes(order.status) ? (
          confirmCancel ? (
            <div className="rounded-xl border border-red-300 bg-red-50 p-4">
              <p className="text-sm font-bold text-red-800">Cancel order {order.orderNumber}?</p>
              <p className="mt-1 text-xs text-red-800">{order.status === 'NEW' ? 'No stock is reserved for this order.' : 'All reserved stock for this order will be released back to available stock.'} This cannot be undone.</p>
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <div className="min-w-[200px] flex-1"><label htmlFor="cancel-reason" className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-red-800">Reason (optional)</label><Input id="cancel-reason" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Customer cancelled, out of stock…" /></div>
                <Button variant="destructive" loading={busy === 'cancel'} disabled={Boolean(busy)} onClick={() => run('cancel')}><Ban /> Confirm cancellation</Button>
                <Button variant="secondary" onClick={() => setConfirmCancel(false)}>Keep order</Button>
              </div>
            </div>
          ) : (
            <Button variant="ghost" className="text-red-700 hover:bg-red-50 hover:text-red-800" onClick={() => setConfirmCancel(true)}><Ban /> Cancel order</Button>
          )
        ) : null}
      </div>
    </Dialog>
  );
}

let orderLineKey = 0;
interface OrderLine { key: number; sku: string; quantity: string; unitPrice: string }
const newOrderLine = (): OrderLine => ({ key: ++orderLineKey, sku: '', quantity: '1', unitPrice: '' });

function NewOrderDialog({ channels, canReserve, onClose, onCreated }: { channels: ChannelOpt[]; canReserve: boolean; onClose: () => void; onCreated: (message: string) => void }) {
  const [channelCode, setChannelCode] = React.useState('WEBSITE');
  const [externalOrderId, setExternalOrderId] = React.useState('');
  const [orderDate, setOrderDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [paymentStatus, setPaymentStatus] = React.useState('PENDING');
  const [paymentMethod, setPaymentMethod] = React.useState('');
  const [customer, setCustomer] = React.useState({ name: '', phone: '', email: '', addressLine1: '', addressLine2: '', city: '', state: '', pincode: '' });
  const [lines, setLines] = React.useState<OrderLine[]>([newOrderLine()]);
  const [shipping, setShipping] = React.useState('0');
  const [discount, setDiscount] = React.useState('0');
  const [notes, setNotes] = React.useState('');
  const [error, setError] = React.useState('');
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const [reserveNow, setReserveNow] = React.useState(canReserve);
  const [knownVariants, setKnownVariants] = React.useState<Record<string, VariantOpt>>({});
  const [suggestions, setSuggestions] = React.useState<VariantOpt[]>([]);
  const [skuQuery, setSkuQuery] = React.useState('');
  const [skuLoading, setSkuLoading] = React.useState(false);
  const channel = channels.find((c) => c.code === channelCode);
  const variantBySku = React.useMemo(() => {
    const map = new Map(Object.entries(knownVariants));
    for (const v of suggestions) map.set(v.sku, v);
    return map;
  }, [knownVariants, suggestions]);

  // Debounced SKU autocomplete. Outdated requests are cancelled, and selected variants stay in memory.
  React.useEffect(() => {
    const q = skuQuery.trim();
    if (!q) {
      setSuggestions([]);
      setSkuLoading(false);
      return;
    }
    const controller = new AbortController();
    setSkuLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiFetch<{ items: VariantOpt[] }>(`/api/variants/search?q=${encodeURIComponent(q)}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setSuggestions(res.items);
        if (res.items.length > 0) {
          setKnownVariants((prev) => {
            const next = { ...prev };
            for (const item of res.items) next[item.sku] = item;
            return next;
          });
          setLines((prev) => prev.map((l) => {
            const match = res.items.find((item) => item.sku === l.sku.trim().toUpperCase());
            return match && l.unitPrice.trim() === '' ? { ...l, unitPrice: String(match.sellingPrice) } : l;
          }));
        }
      } catch {
        // Cancelled or offline; keep the last known variants.
      } finally {
        if (!controller.signal.aborted) setSkuLoading(false);
      }
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [skuQuery]);

  // Same rounding as the server: round each line to 2 decimals, then sum.
  const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const subtotal = round2(lines.reduce((s, l) => s + round2((Number(l.quantity) || 0) * (Number(l.unitPrice) || 0)), 0));
  const shippingValue = round2(Number(shipping) || 0);
  const discountValue = round2(Number(discount) || 0);
  const total = round2(subtotal + shippingValue - discountValue);
  const discountTooHigh = discountValue > subtotal + 0.0001;

  function updateLine(key: number, patch: Partial<OrderLine>) {
    setLines((prev) => prev.map((l) => {
      if (l.key !== key) return l;
      const next = { ...l, ...patch };
      if (patch.sku !== undefined) {
        const v = variantBySku.get(patch.sku.trim().toUpperCase());
        if (v) next.unitPrice = String(v.sellingPrice);
      }
      return next;
    }));
  }

  async function resolveVariant(sku: string): Promise<VariantOpt | null> {
    try {
      const res = await apiFetch<{ items: VariantOpt[] }>(`/api/variants/search?q=${encodeURIComponent(sku)}`);
      return res.items.find((item) => item.sku === sku) ?? null;
    } catch {
      return null;
    }
  }

  function validateNewOrder(items: { sku: string; quantity: number; unitPrice: number }[]): Record<string, string> {
    const errs: Record<string, string> = {};
    if (customer.name.trim().length < 2) errs.name = 'Customer name is required.';
    if (!customer.phone.trim()) errs.phone = 'Mobile number is required.';
    else if (!isValidIndianMobile(customer.phone)) errs.phone = INDIAN_MOBILE_ERROR;
    if (customer.email.trim() && !isValidEmail(customer.email)) errs.email = EMAIL_ERROR;
    if (customer.addressLine1.trim().length < 3) errs.addressLine1 = 'Shipping address is required.';
    if (customer.city.trim().length < 2) errs.city = 'City is required.';
    if (customer.state.trim().length < 2) errs.state = 'State is required.';
    if (!isValidPinCode(customer.pincode)) errs.pincode = 'PIN code must be exactly 6 digits.';
    items.forEach((item, idx) => {
      if (!item.sku) errs[`line-${idx}-sku`] = 'Enter a SKU.';
      if (!Number.isInteger(item.quantity) || item.quantity < 1) errs[`line-${idx}-qty`] = 'Quantity must be a whole number of at least 1.';
      if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) errs[`line-${idx}-price`] = 'Enter a valid price (zero or more).';
    });
    if (!Number.isFinite(Number(shipping)) || Number(shipping) < 0) errs.shipping = 'Shipping charges must be zero or more.';
    if (!Number.isFinite(Number(discount)) || Number(discount) < 0) errs.discount = 'Discount must be zero or more.';
    else if (discountTooHigh) errs.discount = `Discount cannot be more than the eligible subtotal (${formatCurrency(subtotal)}).`;
    else if (total < 0) errs.discount = 'Discount cannot make the total negative.';
    return errs;
  }

  function mapServerDetails(details: unknown): Record<string, string> {
    const mapped: Record<string, string> = {};
    if (!Array.isArray(details)) return mapped;
    for (const entry of details) {
      if (!entry || typeof entry !== 'object') continue;
      const { path, message } = entry as { path?: unknown; message?: unknown };
      if (typeof path !== 'string' || typeof message !== 'string') continue;
      const parts = path.split('.');
      let key = path;
      if (parts[0] === 'customer' && parts[1]) key = parts[1];
      else if (parts[0] === 'shippingCharges') key = 'shipping';
      else if (parts[0] === 'items' && parts[1] !== undefined && parts[2]) {
        const idx = Number(parts[1]);
        const field = parts[2] === 'quantity' ? 'qty' : parts[2] === 'unitPrice' ? 'price' : 'sku';
        key = `line-${idx}-${field}`;
      }
      if (!mapped[key]) mapped[key] = message;
    }
    return mapped;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError('');
    if (channel?.requiresExternalId && !externalOrderId.trim()) { setError(`${channel.name} orders need an external marketplace order ID.`); return; }
    const items = lines.map((l) => ({ sku: l.sku.trim().toUpperCase(), quantity: Number(l.quantity), unitPrice: Number(l.unitPrice) }));
    const errs = validateNewOrder(items);
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      setError('Check the highlighted fields and try again.');
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      // Typed or scanned SKUs that were never suggested are verified on the server before submit.
      const lookup = new Map(variantBySku);
      const unknownSkus = [...new Set(items.map((i) => i.sku).filter((sku) => !lookup.has(sku)))];
      if (unknownSkus.length > 0) {
        const found = await Promise.all(unknownSkus.map(resolveVariant));
        const resolved = found.filter((v): v is VariantOpt => Boolean(v));
        if (resolved.length > 0) {
          setKnownVariants((prev) => {
            const next = { ...prev };
            for (const v of resolved) next[v.sku] = v;
            return next;
          });
          for (const v of resolved) lookup.set(v.sku, v);
        }
        if (unknownSkus.some((sku) => !lookup.has(sku))) {
          setError('One or more SKUs are not active variants. Pick a SKU from the suggestions.');
          return;
        }
      }
      const res = await apiFetch<{ order: OrderRow }>('/api/orders', {
        method: 'POST',
        json: {
          channelCode, externalOrderId: externalOrderId.trim() || null, orderDate: orderDate || null, paymentStatus, paymentMethod: paymentMethod || null,
          customer: { ...customer, email: customer.email || null, addressLine2: customer.addressLine2 || null }, items,
          shippingCharges: Number(shipping) || 0, discount: Number(discount) || 0, notes: notes || null,
        },
      });
      let message = `Order ${res.order.orderNumber} created for ${res.order.customer.name}. Reserve stock before picking.`;
      if (reserveNow && canReserve) {
        try {
          const reserved = await apiFetch<{ order: OrderRow; message: string }>(`/api/orders/${res.order.id}/reserve`, { method: 'POST', json: {} });
          message = `Order ${res.order.orderNumber} created. ${reserved.message}`;
        } catch (err) {
          message = `Order ${res.order.orderNumber} created, but stock was not reserved: ${err instanceof Error ? err.message : 'Reserve failed.'} Reserve it from the Orders list.`;
        }
      }
      onCreated(message);
    } catch (err) {
      if (err instanceof ClientApiError) setFieldErrors(mapServerDetails(err.details));
      setError(err instanceof Error ? err.message : 'Could not create order.');
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onClose={onClose} title="New order" description="Manual order entry for the website or a marketplace. Save time with Reserve stock right after creating, or reserve it later from the Orders list." size="xl">
      <form onSubmit={submit} className="space-y-5" noValidate>
        {error ? <Alert variant="error">{error}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Sales channel" htmlFor="no-channel"><Select id="no-channel" value={channelCode} onChange={(e) => setChannelCode(e.target.value)}>{channels.map((c) => <option key={c.id} value={c.code}>{c.name}</option>)}</Select></Field>
          <Field label={`External order ID${channel?.requiresExternalId ? ' (required)' : ' (optional)'}`} htmlFor="no-ext" className="sm:col-span-2"><Input id="no-ext" required={channel?.requiresExternalId} value={externalOrderId} onChange={(e) => setExternalOrderId(e.target.value)} placeholder={channel?.requiresExternalId ? 'Marketplace order number' : 'Website order number if available'} /></Field>
          <Field label="Order date" htmlFor="no-date"><Input id="no-date" type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} /></Field>
          <Field label="Payment status" htmlFor="no-pay"><Select id="no-pay" value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)}>{['PENDING', 'PAID', 'COD', 'FAILED', 'REFUNDED'].map((s) => <option key={s} value={s}>{s}</option>)}</Select></Field>
          <Field label="Payment method (optional)" htmlFor="no-pm"><Input id="no-pm" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} placeholder="UPI, Card, COD…" /></Field>
        </div>

        <fieldset>
          <legend className="mb-2 text-xs font-semibold uppercase tracking-wider text-neutral-500">Customer &amp; shipping address</legend>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Full name" htmlFor="c-name" error={fieldErrors.name}><Input id="c-name" required value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} /></Field>
            <Field label="Phone" htmlFor="c-phone" error={fieldErrors.phone}><Input id="c-phone" required value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} placeholder="10-digit mobile, e.g. 9876543210" /></Field>
            <Field label="Email (optional)" htmlFor="c-email" error={fieldErrors.email}><Input id="c-email" type="email" value={customer.email} onChange={(e) => setCustomer({ ...customer, email: e.target.value })} /></Field>
            <Field label="Address line 1" htmlFor="c-addr1" className="sm:col-span-2" error={fieldErrors.addressLine1}><Input id="c-addr1" required value={customer.addressLine1} onChange={(e) => setCustomer({ ...customer, addressLine1: e.target.value })} /></Field>
            <Field label="Address line 2 (optional)" htmlFor="c-addr2"><Input id="c-addr2" value={customer.addressLine2} onChange={(e) => setCustomer({ ...customer, addressLine2: e.target.value })} /></Field>
            <Field label="City" htmlFor="c-city" error={fieldErrors.city}><Input id="c-city" required value={customer.city} onChange={(e) => setCustomer({ ...customer, city: e.target.value })} /></Field>
            <Field label="State" htmlFor="c-state" error={fieldErrors.state}><Input id="c-state" required value={customer.state} onChange={(e) => setCustomer({ ...customer, state: e.target.value })} /></Field>
            <Field label="Pincode" htmlFor="c-pin" error={fieldErrors.pincode}><Input id="c-pin" required inputMode="numeric" maxLength={6} value={customer.pincode} onChange={(e) => setCustomer({ ...customer, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })} placeholder="452001" /></Field>
          </div>
        </fieldset>

        <div>
          <div className="mb-2 flex items-center justify-between"><p className="field-label mb-0">Order items{skuLoading ? <span className="ml-2 font-normal normal-case tracking-normal text-neutral-500">Searching SKUs…</span> : null}</p><Button type="button" size="sm" variant="secondary" onClick={() => setLines((p) => [...p, newOrderLine()])}><Plus /> Add item</Button></div>
          <datalist id="order-sku-options">{suggestions.map((v) => <option key={v.id} value={v.sku}>{v.label} · {v.available} available</option>)}</datalist>
          <div className="space-y-2">
            {lines.map((l, idx) => {
              const known = variantBySku.get(l.sku.trim().toUpperCase());
              return (
                <div key={l.key} className="grid gap-2.5 rounded-xl border border-neutral-200 bg-neutral-50/50 p-3 sm:grid-cols-[minmax(0,1fr)_92px_130px_auto] sm:items-end">
                  <Field label={`SKU (line ${idx + 1})`} htmlFor={`ol-sku-${l.key}`} error={fieldErrors[`line-${idx}-sku`]}><Input id={`ol-sku-${l.key}`} list="order-sku-options" required value={l.sku} onChange={(e) => { const sku = e.target.value.toUpperCase(); setSkuQuery(sku); updateLine(l.key, { sku }); }} onFocus={() => setSkuQuery(l.sku)} placeholder="Type SKU, barcode or product name" className="font-mono text-xs font-semibold" autoComplete="off" /></Field>
                  <Field label="Quantity" htmlFor={`ol-qty-${l.key}`} error={fieldErrors[`line-${idx}-qty`]}><Input id={`ol-qty-${l.key}`} type="number" min={1} step={1} required value={l.quantity} onChange={(e) => updateLine(l.key, { quantity: e.target.value })} /></Field>
                  <Field label="Unit price ₹" htmlFor={`ol-price-${l.key}`} error={fieldErrors[`line-${idx}-price`]}><Input id={`ol-price-${l.key}`} type="number" min={0} step="0.01" required value={l.unitPrice} onChange={(e) => updateLine(l.key, { unitPrice: e.target.value })} /></Field>
                  <Button type="button" size="icon" variant="ghost" onClick={() => setLines((prev) => prev.length === 1 ? [newOrderLine()] : prev.filter((x) => x.key !== l.key))} aria-label="Remove item"><Ban className="text-red-600" /></Button>
                  {l.sku.trim() ? <p className="text-xs text-neutral-500 sm:col-span-4">{known ? `${known.label} · ${known.available} available · selling price ${formatCurrency(known.sellingPrice)}` : skuLoading ? 'Searching SKUs…' : 'SKU is not an active variant.'}</p> : null}
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Shipping charges ₹" htmlFor="no-ship" error={fieldErrors.shipping}><Input id="no-ship" type="number" min={0} step="0.01" value={shipping} onChange={(e) => setShipping(e.target.value)} /></Field>
          <Field label="Discount ₹" htmlFor="no-disc" error={fieldErrors.discount} hint={`Maximum ${formatCurrency(Math.max(0, subtotal))} (eligible subtotal).`}><Input id="no-disc" type="number" min={0} step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
          <Field label="Notes (optional)" htmlFor="no-notes" className="sm:col-span-2"><Input id="no-notes" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </div>
        <div className="flex flex-col gap-2 rounded-xl bg-neutral-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm text-neutral-600">Subtotal {formatCurrency(subtotal)} · Shipping {formatCurrency(shippingValue)} · Discount {formatCurrency(discountValue)} · Total <strong className={discountTooHigh || total < 0 ? 'text-red-600' : 'text-ink'}>{formatCurrency(Math.max(0, total))}</strong></p>
            {canReserve ? <label className="mt-1.5 flex items-center gap-2 text-sm text-neutral-700"><Checkbox checked={reserveNow} onChange={(e) => setReserveNow(e.target.checked)} /> Reserve stock right after creating</label> : null}
          </div>
          <div className="flex gap-2"><Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" loading={busy} disabled={busy}><Plus /> Create order</Button></div>
        </div>
      </form>
    </Dialog>
  );
}


