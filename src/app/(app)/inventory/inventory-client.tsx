'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRightLeft, ChevronDown, ChevronRight, ClipboardList, PackageMinus, Plus, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import { FilterBar, SearchInput } from '@/components/ui/filters';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { formatLocation } from '@/lib/location';
import { cn, formatDate } from '@/lib/utils';
import { ProductQuickView, invalidateProductQuickView } from '@/components/product-quick-view';
import { useSortable } from '@/lib/use-sortable';
import { useSortHeader } from '@/components/ui/table-sort';

interface InventoryRow {
  id: string; sku: string; barcodeValue: string; productName: string; productId: string; category: string; designCode: string; colour: string; size: string;
  location: string | null; locationId: string | null; onHand: number; reserved: number; available: number; damaged: number; qualityHold: number; reorderLevel: number; openingStock: number;
  totalReceived: number; totalSold: number; totalReturned: number; isActive: boolean;
}
interface CountRow { id: string; countNumber: string; status: string; notes: string | null; createdAt: string; warehouse: { name: string; code: string }; createdBy: { name: string }; approvedBy: { name: string } | null; _count: { items: number } }
interface ListData { items: InventoryRow[]; total: number; page: number; pageSize: number; search: string; filter: string; categoryId: string; colourId: string }
interface Meta { categories: { id: string; name: string }[]; colours: { id: string; name: string }[]; locations: { id: string; code: string; rack: string | null; shelf: string | null; bin: string | null; description: string | null; warehouse: { code: string; name: string } }[] }

export function InventoryClient({ initial, counts, meta, canStockOut, canAdjust, canCount, canTransfer }: { initial: ListData; counts: CountRow[]; meta: Meta; canStockOut: boolean; canAdjust: boolean; canCount: boolean; canTransfer: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [search, setSearch] = React.useState(initial.search);
  const [filter, setFilter] = React.useState(initial.filter);
  const [categoryId, setCategoryId] = React.useState(initial.categoryId);
  const [colourId, setColourId] = React.useState(initial.colourId);
  const [collapsed, setCollapsed] = React.useState<Set<string>>(new Set());
  const [groupByProduct, setGroupByProduct] = React.useState(true);
  const [stockOut, setStockOut] = React.useState<InventoryRow | null>(null);
  const [adjust, setAdjust] = React.useState<InventoryRow | null>(null);
  const [transfer, setTransfer] = React.useState<InventoryRow | null>(null);
  const [countOpen, setCountOpen] = React.useState(false);

  const { sortKey, sortDir, toggle, sorted } = useSortable(initial.items, 'productName', 'asc');

  function navigate(page = 1, next?: { search?: string; filter?: string; categoryId?: string; colourId?: string }) {
    const params = new URLSearchParams();
    const s = next?.search ?? search; const f = next?.filter ?? filter;
    const c = next?.categoryId ?? categoryId; const col = next?.colourId ?? colourId;
    if (s) params.set('search', s);
    if (f) params.set('filter', f);
    if (c) params.set('categoryId', c);
    if (col) params.set('colourId', col);
    if (page > 1) params.set('page', String(page));
    router.push(`/inventory${params.toString() ? `?${params.toString()}` : ''}`);
  }

  const pages = Math.max(1, Math.ceil(initial.total / initial.pageSize));

  // group sorted items by product
  const groups = React.useMemo(() => {
    const map = new Map<string, InventoryRow[]>();
    for (const r of sorted) {
      if (!map.has(r.productId)) map.set(r.productId, []);
      map.get(r.productId)!.push(r);
    }
    return Array.from(map.entries()).map(([pid, rows]) => ({ pid, name: rows[0].productName, category: rows[0].category, rows }));
  }, [sorted]);

  function toggleGroup(pid: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) next.delete(pid); else next.add(pid);
      return next;
    });
  }

  const SortTh = useSortHeader(sortKey, sortDir, toggle);

  return (
    <div>
      <PageHeader
        title="Inventory"
        description="Available stock = physical on-hand stock − reserved stock. Every change is written to an immutable movement ledger."
        actions={<Link href="/stock-in" className="inline-flex h-10 items-center gap-2 rounded-lg bg-ink px-4 text-sm font-semibold text-white hover:bg-neutral-800"><Plus className="h-4 w-4" /> Receive stock</Link>}
      />

      <FilterBar onSubmit={(e) => { e.preventDefault(); navigate(1); }}>
        <SearchInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search SKU, barcode, product or location" aria-label="Search inventory" />
        <Select value={categoryId} onChange={(e) => { setCategoryId(e.target.value); navigate(1, { categoryId: e.target.value }); }} className="w-[150px]" aria-label="Filter by category">
          <option value="">All categories</option>
          {meta.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Select value={colourId} onChange={(e) => { setColourId(e.target.value); navigate(1, { colourId: e.target.value }); }} className="w-[150px]" aria-label="Filter by colour">
          <option value="">All colours</option>
          {meta.colours.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <div className="inline-flex rounded-lg border border-neutral-200 bg-white p-0.5" role="group" aria-label="Stock filter">
          {([['', 'All'], ['low', 'Low stock'], ['out', 'Out of stock']] as const).map(([val, label]) => (
            <button key={val} type="button" onClick={() => { setFilter(val); navigate(1, { filter: val }); }} className={cn('rounded-md px-3 py-1.5 text-xs font-semibold transition-colors', filter === val ? 'bg-ink text-white' : 'text-neutral-700 hover:bg-neutral-100')} aria-pressed={filter === val}>{label}</button>
          ))}
        </div>
        <Button type="submit" variant="secondary">Search</Button>
        {search || filter || categoryId || colourId ? <Button type="button" variant="ghost" onClick={() => { setSearch(''); setFilter(''); setCategoryId(''); setColourId(''); router.push('/inventory'); }}>Clear</Button> : null}
        <div className="ml-auto flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setGroupByProduct((g) => !g)}>{groupByProduct ? 'Flat list' : 'Group by product'}</Button>
          {canCount ? <Button type="button" variant="outline" size="sm" onClick={() => setCountOpen(true)}><ClipboardList /> New stock count</Button> : null}
        </div>
      </FilterBar>

      <div className="table-wrap">
        {initial.items.length === 0 ? (
          <EmptyState icon={ClipboardList} title="No stock records found" description="Try another search or filter. New variants appear here as soon as they are created. To add stock, set opening stock when creating a product or receive a purchase." action={<Link href="/stock-in" className="inline-flex h-9 items-center gap-2 rounded-lg bg-ink px-3 text-sm font-semibold text-white hover:bg-neutral-800"><Plus className="h-4 w-4" /> Receive stock</Link>} />
        ) : groupByProduct ? (
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: 32 }}></th>
                <SortTh k="sku" label="SKU / Product" />
                <SortTh k="colour" label="Colour / Size" />
                <th>Location</th>
                <SortTh k="openingStock" label="Opening" className="text-right" />
                <SortTh k="totalReceived" label="Received" className="text-right" />
                <SortTh k="totalSold" label="Sold" className="text-right" />
                <SortTh k="totalReturned" label="Returned" className="text-right" />
                <SortTh k="onHand" label="On hand" className="text-right" />
                <SortTh k="reserved" label="Reserved" className="text-right" />
                <SortTh k="available" label="Available" className="text-right" />
                <SortTh k="damaged" label="Damaged" className="text-right" />
                <SortTh k="qualityHold" label="Q. hold" className="text-right" />
                <SortTh k="reorderLevel" label="Reorder" className="text-right" />
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => {
                const isOpen = !collapsed.has(g.pid);
                const totalOnHand = g.rows.reduce((s, r) => s + r.onHand, 0);
                const totalAvail = g.rows.reduce((s, r) => s + r.available, 0);
                return (
                  <React.Fragment key={g.pid}>
                    <tr className="bg-neutral-50">
                      <td>
                        <button type="button" onClick={() => toggleGroup(g.pid)} className="inline-flex h-6 w-6 items-center justify-center rounded hover:bg-neutral-200" aria-label={isOpen ? 'Collapse' : 'Expand'}>
                          {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </button>
                      </td>
                      <td colSpan={1}>
                        <div className="min-w-[180px]">
                          <p className="font-semibold text-ink"><ProductQuickView productId={g.pid}>{g.name}</ProductQuickView></p>
                          <p className="text-xs text-neutral-500">{g.category} · {g.rows.length} SKU{g.rows.length === 1 ? '' : 's'} · {totalOnHand} on hand · {totalAvail} available</p>
                        </div>
                      </td>
                      <td colSpan={14}></td>
                    </tr>
                    {isOpen && g.rows.map((v) => (
                      <tr key={v.id}>
                        <td></td>
                        <td><div className="min-w-[180px] pl-2"><ProductQuickView variantId={v.id}><Link href={`/variants/${v.id}`} className="font-mono text-xs font-bold text-ink hover:underline">{v.sku}</Link></ProductQuickView><p className="mt-0.5 text-sm text-neutral-700"><ProductQuickView variantId={v.id}><Link href={`/products/${v.productId}`} className="hover:underline">{v.productName}</Link></ProductQuickView></p></div></td>
                        <td className="whitespace-nowrap text-sm">{v.colour}<br /><span className="text-xs text-neutral-500">{v.size}</span></td>
                        <td className="whitespace-nowrap text-xs">{v.location ?? <span className="text-neutral-400">Not assigned</span>}</td>
                        <td className="text-right tabular-nums text-neutral-600">{v.openingStock}</td>
                        <td className="text-right tabular-nums text-neutral-600">{v.totalReceived}</td>
                        <td className="text-right tabular-nums text-neutral-600">{v.totalSold}</td>
                        <td className="text-right tabular-nums text-neutral-600">{v.totalReturned}</td>
                        <td className="text-right font-semibold tabular-nums">{v.onHand}</td>
                        <td className="text-right tabular-nums">{v.reserved}</td>
                        <td className="text-right font-bold tabular-nums">{v.available}</td>
                        <td className="text-right tabular-nums">{v.damaged}</td>
                        <td className="text-right tabular-nums">{v.qualityHold}</td>
                        <td className="text-right tabular-nums">{v.reorderLevel}</td>
                        <td><Badge variant={v.available <= 0 ? 'danger' : v.available <= v.reorderLevel ? 'warning' : 'success'}>{v.available <= 0 ? 'Out of stock' : v.available <= v.reorderLevel ? 'Low stock' : 'In stock'}</Badge></td>
                        <td>
                          <div className="flex justify-end gap-1">
                            {canStockOut ? <Button size="sm" variant="ghost" onClick={() => setStockOut(v)}><PackageMinus /> Stock out</Button> : null}
                            {canAdjust ? <Button size="sm" variant="ghost" onClick={() => setAdjust(v)}><SlidersHorizontal /> Adjust</Button> : null}
                            {canTransfer ? <Button size="sm" variant="ghost" onClick={() => setTransfer(v)}><ArrowRightLeft /> Transfer</Button> : null}
                            <Link href={`/stock-in?sku=${encodeURIComponent(v.sku)}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-100" title={`Receive ${v.sku}`}><Plus className="h-3.5 w-3.5" /> Receive</Link>
                            {!canStockOut && !canAdjust ? <span className="text-xs text-neutral-400">View only</span> : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <SortTh k="sku" label="SKU / Product" />
                <SortTh k="colour" label="Colour / Size" />
                <th>Location</th>
                <SortTh k="openingStock" label="Opening" className="text-right" />
                <SortTh k="totalReceived" label="Received" className="text-right" />
                <SortTh k="totalSold" label="Sold" className="text-right" />
                <SortTh k="totalReturned" label="Returned" className="text-right" />
                <SortTh k="onHand" label="On hand" className="text-right" />
                <SortTh k="reserved" label="Reserved" className="text-right" />
                <SortTh k="available" label="Available" className="text-right" />
                <SortTh k="damaged" label="Damaged" className="text-right" />
                <SortTh k="qualityHold" label="Q. hold" className="text-right" />
                <SortTh k="reorderLevel" label="Reorder" className="text-right" />
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((v) => (
                <tr key={v.id}>
                  <td><div className="min-w-[180px]"><ProductQuickView variantId={v.id}><Link href={`/variants/${v.id}`} className="font-mono text-xs font-bold text-ink hover:underline">{v.sku}</Link></ProductQuickView><p className="mt-0.5 text-sm text-neutral-700"><ProductQuickView variantId={v.id}><Link href={`/products/${v.productId}`} className="hover:underline">{v.productName}</Link></ProductQuickView></p></div></td>
                  <td className="whitespace-nowrap text-sm">{v.colour}<br /><span className="text-xs text-neutral-500">{v.size}</span></td>
                  <td className="whitespace-nowrap text-xs">{v.location ?? <span className="text-neutral-400">Not assigned</span>}</td>
                  <td className="text-right tabular-nums text-neutral-600">{v.openingStock}</td>
                  <td className="text-right tabular-nums text-neutral-600">{v.totalReceived}</td>
                  <td className="text-right tabular-nums text-neutral-600">{v.totalSold}</td>
                  <td className="text-right tabular-nums text-neutral-600">{v.totalReturned}</td>
                  <td className="text-right font-semibold tabular-nums">{v.onHand}</td>
                  <td className="text-right tabular-nums">{v.reserved}</td>
                                    <td className="text-right font-bold tabular-nums">{v.available}</td>
                  <td className="text-right tabular-nums">{v.damaged}</td>
                  <td className="text-right tabular-nums">{v.qualityHold}</td>
                  <td className="text-right tabular-nums">{v.reorderLevel}</td>
                  <td><Badge variant={v.available <= 0 ? 'danger' : v.available <= v.reorderLevel ? 'warning' : 'success'}>{v.available <= 0 ? 'Out of stock' : v.available <= v.reorderLevel ? 'Low stock' : 'In stock'}</Badge></td>
                  <td>
                    <div className="flex justify-end gap-1">
                      {canStockOut ? <Button size="sm" variant="ghost" onClick={() => setStockOut(v)}><PackageMinus /> Stock out</Button> : null}
                      {canAdjust ? <Button size="sm" variant="ghost" onClick={() => setAdjust(v)}><SlidersHorizontal /> Adjust</Button> : null}
                      {canTransfer ? <Button size="sm" variant="ghost" onClick={() => setTransfer(v)}><ArrowRightLeft /> Transfer</Button> : null}
                      <Link href={`/stock-in?sku=${encodeURIComponent(v.sku)}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-100" title={`Receive ${v.sku}`}><Plus className="h-3.5 w-3.5" /> Receive</Link>
                      {!canStockOut && !canAdjust ? <span className="text-xs text-neutral-400">View only</span> : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-neutral-500">
        <span>Showing {initial.items.length === 0 ? 0 : (initial.page - 1) * initial.pageSize + 1}–{Math.min(initial.page * initial.pageSize, initial.total)} of {initial.total} SKUs</span>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" disabled={initial.page <= 1} onClick={() => navigate(initial.page - 1)}>Previous</Button>
          <span className="text-xs">Page {initial.page} of {pages}</span>
          <Button size="sm" variant="secondary" disabled={initial.page >= pages} onClick={() => navigate(initial.page + 1)}>Next</Button>
        </div>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Stock count sessions</CardTitle>
          <CardDescription>Physical counts are compared with system stock. Discrepancies post to the ledger only after administrator approval.</CardDescription>
        </CardHeader>
        <CardContent>
          {counts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-neutral-300 px-4 py-6 text-center text-sm text-neutral-500">No stock count sessions yet.{canCount ? ' Use “New stock count” to start one.' : ''}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead><tr><th>Count</th><th>Warehouse</th><th>Status</th><th className="text-right">SKUs</th><th>Created</th><th>Approved by</th><th className="text-right">Open</th></tr></thead>
                <tbody>
                  {counts.map((c) => (
                    <tr key={c.id}>
                      <td className="font-mono text-xs font-semibold">{c.countNumber}</td>
                      <td>{c.warehouse.name}</td>
                      <td><Badge variant={statusVariant(c.status)}>{c.status}</Badge></td>
                      <td className="text-right tabular-nums">{c._count.items}</td>
                      <td className="whitespace-nowrap text-xs">{formatDate(c.createdAt, true)} · {c.createdBy.name}</td>
                      <td className="text-xs">{c.approvedBy?.name ?? '—'}</td>
                      <td className="text-right"><Link href={`/inventory/counts/${c.id}`} className="inline-flex h-8 items-center rounded-lg border border-neutral-300 px-3 text-xs font-semibold hover:bg-neutral-100">Open count</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {stockOut ? <StockOutDialog key={stockOut.id} variant={stockOut} onClose={() => setStockOut(null)} onDone={(msg) => { toast(msg, 'success'); setStockOut(null); router.refresh(); }} /> : null}
      {adjust ? <AdjustmentDialog key={adjust.id} variant={adjust} onClose={() => setAdjust(null)} onDone={(msg) => { toast(msg, 'success'); setAdjust(null); router.refresh(); }} /> : null}
      {transfer ? <LocationTransferDialog key={transfer.id} variant={transfer} locations={meta.locations} onClose={() => setTransfer(null)} onDone={(msg) => { toast(msg, 'success'); setTransfer(null); router.refresh(); }} /> : null}
      <NewCountDialog open={countOpen} onClose={() => setCountOpen(false)} />
    </div>
  );
}

// ... keep StockOutDialog, AdjustmentDialog, NewCountDialog unchanged (paste from original)

function StockOutDialog({ variant, onClose, onDone }: { variant: InventoryRow; onClose: () => void; onDone: (message: string) => void }) {
  const [quantity, setQuantity] = React.useState('1');
  const [reason, setReason] = React.useState('');
  const [reference, setReference] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('');
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1) { setError('Enter a whole number of at least 1.'); return; }
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/inventory/stock-out', { method: 'POST', json: { variantId: variant.id, quantity: qty, reason, reference: reference || null } });
      invalidateProductQuickView(variant.productId, variant.id);
      onDone(res.message);
    } catch (err) { setError(err instanceof Error ? err.message : 'Stock out failed.'); } finally { setBusy(false); }
  }

  return (
    <Dialog open onClose={onClose} title="Stock out" description={`${variant.productName} · ${variant.sku}`} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="destructive" type="submit" form="stock-out-form" loading={busy}><PackageMinus /> Remove stock</Button></>}>
      <form id="stock-out-form" onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <div className="rounded-lg bg-neutral-50 px-3.5 py-2.5 text-sm">On hand <strong>{variant.onHand}</strong> · Reserved <strong>{variant.reserved}</strong> · Available <strong>{variant.available}</strong></div>
        <Field label="Quantity to remove" htmlFor="so-qty"><Input id="so-qty" type="number" min={1} step={1} required value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Field>
        <Field label="Reason" htmlFor="so-reason" hint="For example: damaged, sample, stock transfer."><Input id="so-reason" required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <Field label="Reference (optional)" htmlFor="so-ref"><Input id="so-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Ticket, transfer or note number" /></Field>
        <p className="text-xs text-neutral-500">Stock out cannot reduce on-hand stock below reserved stock. Use Stock Adjustment (administrator) for corrections.</p>
      </form>
    </Dialog>
  );
}

function AdjustmentDialog({ variant, onClose, onDone }: { variant: InventoryRow; onClose: () => void; onDone: (message: string) => void }) {
  const [delta, setDelta] = React.useState('');
  const [reason, setReason] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [allowNegative, setAllowNegative] = React.useState(false);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('');
    const qty = Number(delta);
    if (!Number.isInteger(qty) || qty === 0) { setError('Enter a non-zero whole number. Use a negative value to reduce stock.'); return; }
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/inventory/adjustment', { method: 'POST', json: { variantId: variant.id, quantityDelta: qty, reason, notes: notes || null, allowNegative } });
      invalidateProductQuickView(variant.productId, variant.id);
      onDone(res.message);
    } catch (err) { setError(err instanceof Error ? err.message : 'Adjustment failed.'); } finally { setBusy(false); }
  }

  return (
    <Dialog open onClose={onClose} title="Stock adjustment (administrator)" description={`${variant.productName} · ${variant.sku}`} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="adjust-form" loading={busy}><SlidersHorizontal /> Post adjustment</Button></>}>
      <form id="adjust-form" onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Alert variant="warning">A stock adjustment changes physical on-hand stock directly. It is recorded as an ADJUSTMENT movement with your name, reason and time. It cannot be edited or deleted.</Alert>
        <div className="rounded-lg bg-neutral-50 px-3.5 py-2.5 text-sm">On hand <strong>{variant.onHand}</strong> · Reserved <strong>{variant.reserved}</strong> · Available <strong>{variant.available}</strong></div>
        <Field label="Quantity change" htmlFor="adj-delta" hint="Positive adds stock, negative removes stock. Example: -2 or 5."><Input id="adj-delta" type="number" step={1} required value={delta} onChange={(e) => setDelta(e.target.value)} placeholder="e.g. -2" /></Field>
        <Field label="Reason" htmlFor="adj-reason"><Input id="adj-reason" required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Physical count correction, damaged unit…" /></Field>
        <Field label="Notes (optional)" htmlFor="adj-notes"><Textarea id="adj-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <label className="flex items-start gap-2 text-sm"><Checkbox className="mt-0.5" checked={allowNegative} onChange={(e) => setAllowNegative(e.target.checked)} /><span>Allow this adjustment to go below zero / reserved stock (controlled administrator exception). A reason is mandatory.</span></label>
      </form>
    </Dialog>
  );
}

interface LocationTransferMovement {
  id: string; type: string; fromLocationId: string | null; toLocationId: string | null; quantity: number; onHandDelta: number; balanceOnHand: number; balanceReserved: number; reason: string | null; notes: string | null; createdAt: string;
}

function locationLabel(locations: Meta['locations'], id: string | null) {
  if (!id) return 'Not assigned';
  const loc = locations.find((l) => l.id === id);
  if (!loc) return id;
  return `${formatLocation(loc)}${loc.description ? ` (${loc.description})` : ''}`;
}

function LocationTransferDialog({ variant, locations, onClose, onDone }: { variant: InventoryRow; locations: Meta['locations']; onClose: () => void; onDone: (message: string) => void }) {
  const defaultDestination = locations.find((l) => l.id !== variant.locationId)?.id ?? '';
  const [toLocationId, setToLocationId] = React.useState(defaultDestination);
  const [quantity, setQuantity] = React.useState('');
  const [reason, setReason] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<{ message: string; movement: LocationTransferMovement } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('');
    if (reason.trim().length < 3) { setError('Enter a reason of at least 3 characters.'); return; }
    const qty = quantity.trim() === '' ? undefined : Number(quantity);
    if (qty !== undefined && (!Number.isInteger(qty) || qty < 0)) { setError('Quantity must be a whole number of 0 or more.'); return; }
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string; movement: LocationTransferMovement }>('/api/inventory/location-transfer', {
        method: 'POST',
        json: { variantId: variant.id, toLocationId: toLocationId || null, quantity: qty, reason: reason.trim(), notes: notes.trim() || null },
      });
      invalidateProductQuickView(variant.productId, variant.id);
      setResult(res);
    } catch (err) { setError(err instanceof Error ? err.message : 'Location transfer failed.'); } finally { setBusy(false); }
  }

  if (result) {
    const m = result.movement;
    return (
      <Dialog open onClose={onClose} title="Location transfer recorded" description={`${variant.productName} · ${variant.sku}`} size="md"
        footer={<Button onClick={() => { onDone(result.message); }}>Done</Button>}>
        <div className="space-y-4">
          <Alert variant="success">{result.message}</Alert>
          <div className="rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm">
            <p className="font-semibold text-ink">Movement {m.id}</p>
            <dl className="mt-2 grid grid-cols-1 gap-1 text-neutral-700 sm:grid-cols-2">
              <div><dt className="text-xs uppercase tracking-wide text-neutral-500">Quantity</dt><dd>{m.quantity}</dd></div>
              <div><dt className="text-xs uppercase tracking-wide text-neutral-500">From</dt><dd>{locationLabel(locations, m.fromLocationId)}</dd></div>
              <div><dt className="text-xs uppercase tracking-wide text-neutral-500">To</dt><dd>{locationLabel(locations, m.toLocationId)}</dd></div>
              <div><dt className="text-xs uppercase tracking-wide text-neutral-500">On hand (unchanged)</dt><dd>{m.balanceOnHand}</dd></div>
              <div><dt className="text-xs uppercase tracking-wide text-neutral-500">Reserved (unchanged)</dt><dd>{m.balanceReserved}</dd></div>
            </dl>
            {m.reason ? <p className="mt-2 text-xs text-neutral-500">Reason: {m.reason}</p> : null}
          </div>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog open onClose={onClose} title="Transfer stock location" description={`${variant.productName} · ${variant.sku}`} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="transfer-form" loading={busy}><ArrowRightLeft /> Transfer</Button></>}>
      <form id="transfer-form" onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <div className="rounded-lg bg-neutral-50 px-3.5 py-2.5 text-sm">Current location <strong>{variant.location ?? 'Not assigned'}</strong> · On hand <strong>{variant.onHand}</strong> · Reserved <strong>{variant.reserved}</strong></div>
        <Field label="Destination location" htmlFor="tr-dest">
          <Select id="tr-dest" value={toLocationId} onChange={(e) => setToLocationId(e.target.value)}>
            {variant.locationId ? <option value="">No location (clear)</option> : null}
            {locations
              .filter((l) => l.id !== variant.locationId)
              .map((l) => <option key={l.id} value={l.id}>{formatLocation(l)}{l.description ? ` — ${l.description}` : ''}</option>)}
          </Select>
        </Field>
        <Field label="Quantity (optional)" htmlFor="tr-qty" hint="Leave blank to transfer all on-hand stock."><Input id="tr-qty" type="number" min={0} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder={String(variant.onHand)} /></Field>
        <Field label="Reason" htmlFor="tr-reason"><Input id="tr-reason" required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Move stock to new rack" /></Field>
        <Field label="Notes (optional)" htmlFor="tr-notes"><Textarea id="tr-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <p className="text-xs leading-relaxed text-neutral-500">Stock quantities do not change. Only the storage location changes, and one immutable TRANSFER movement is written.</p>
      </form>
    </Dialog>
  );
}

function NewCountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { toast } = useToast();
  const [notes, setNotes] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const res = await apiFetch<{ count: { id: string; countNumber: string; items: unknown[] } }>('/api/inventory/stock-count', { method: 'POST', json: { notes: notes || null } });
      toast(`Stock count ${res.count.countNumber} created with ${res.count.items.length} SKUs.`, 'success');
      onClose();
      router.push(`/inventory/counts/${res.count.id}`);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not create stock count.'); } finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Start a physical stock count" description="Every active SKU is added to the count with its current system quantity." size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="new-count-form" loading={busy}><ClipboardList /> Create count session</Button></>}>
      <form id="new-count-form" onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Field label="Notes (optional)" htmlFor="count-notes"><Textarea id="count-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="For example: month-end count, zone A rack" /></Field>
        <p className="text-xs leading-relaxed text-neutral-500">Stock quantities are frozen as system quantities when the session is created. Scanning or typing counted quantities does not change stock. After submission, an administrator reviews and approves the discrepancies.</p>
      </form>
    </Dialog>
  );
}
