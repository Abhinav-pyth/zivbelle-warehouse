'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Barcode, Pencil, Plus, Ruler, Search, Trash2, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Select } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { formatLocation } from '@/lib/location';
import { ProductQuickView } from '@/components/product-quick-view';
import { useSortable } from '@/lib/use-sortable';
import { useSortHeader } from '@/components/ui/table-sort';

interface VariantRow {
  id: string; sku: string; barcodeValue: string; gtin: string | null; productId: string; productName: string; designCode: string; category: string;
  imageUrl: string | null; colour: string; colourId: string; size: string; sizeId: string; costPrice: number; sellingPrice: number; mrp: number | null;
  weightGrams: number | null; reorderLevel: number; isActive: boolean; location: string | null; locationId: string | null;
  onHand: number; reserved: number; available: number; totalReceived: number; totalSold: number; damaged: number; openingStock: number;
}
interface Meta {
  products: { id: string; name: string; designCode: string; costPrice: number; sellingPrice: number; mrp: number; category: { code: string; name: string } }[];
  colours: { id: string; name: string; code: string }[];
  sizes: { id: string; label: string; sortOrder: number }[];
  locations: { id: string; code: string; rack: string | null; shelf: string | null; bin: string | null; warehouse: { code: string } }[];
  categories: { id: string; name: string }[];
}
interface ListData { items: VariantRow[]; total: number; page: number; pageSize: number; search: string; stock: string; categoryId: string; colourId: string }

export function VariantsClient({ initial, meta, canWrite, canEditSku, canDelete }: { initial: ListData; meta: Meta; canWrite: boolean; canEditSku: boolean; canDelete: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [search, setSearch] = React.useState(initial.search);
  const [stock, setStock] = React.useState(initial.stock);
  const [categoryId, setCategoryId] = React.useState(initial.categoryId);
  const [colourId, setColourId] = React.useState(initial.colourId);
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<VariantRow | null>(null);
  const [archiving, setArchiving] = React.useState<VariantRow | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [items, setItems] = React.useState(initial.items);

  React.useEffect(() => { setItems(initial.items); }, [initial.items]);

  const { sortKey, sortDir, toggle, sorted } = useSortable(items, 'sku', 'asc');

  function navigate(page = 1, next?: { search?: string; stock?: string; categoryId?: string; colourId?: string }) {
    const params = new URLSearchParams();
    const s = next?.search ?? search; const st = next?.stock ?? stock;
    const c = next?.categoryId ?? categoryId; const col = next?.colourId ?? colourId;
    if (s) params.set('search', s);
    if (st) params.set('stock', st);
    if (c) params.set('categoryId', c);
    if (col) params.set('colourId', col);
    if (page > 1) params.set('page', String(page));
    router.push(`/variants${params.toString() ? `?${params.toString()}` : ''}`);
  }

  async function archive() {
    if (!archiving) return;
    const target = archiving;
    setBusy(true);
    // Optimistic removal from the list.
    setItems((prev) => prev.filter((v) => v.id !== target.id));
    try {
      await apiFetch(`/api/variants/${target.id}`, { method: 'DELETE' });
      toast(`${target.sku} archived.`, 'success'); setArchiving(null); router.refresh();
    } catch (e) {
      // Revert on failure.
      setItems((prev) => [target, ...prev]);
      toast(e instanceof Error ? e.message : 'Could not archive SKU.', 'error');
    } finally { setBusy(false); }
  }

  const pages = Math.max(1, Math.ceil(initial.total / initial.pageSize));

  const SortTh = useSortHeader(sortKey, sortDir, toggle);

  return (
    <div>
      <PageHeader
        title="Product Variants"
        description="Every colour and shoe size is a unique SKU with its own Code 128 barcode, prices and stock balance."
        actions={<>
          <Link href="/size-chart" className="inline-flex"><Button variant="secondary"><Ruler /> Size chart</Button></Link>
          {canWrite ? <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus /> Add variant</Button> : null}
        </>}
      />

      <Card className="mb-4">
        <CardContent className="px-4 py-3.5">
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); navigate(1); }}>
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search SKU, barcode, product name or design code" className="pl-9" aria-label="Search variants" />
            </div>
            <Select value={categoryId} onChange={(e) => { setCategoryId(e.target.value); navigate(1, { categoryId: e.target.value }); }} className="w-[160px]" aria-label="Filter by category">
              <option value="">All categories</option>
              {meta.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <Select value={colourId} onChange={(e) => { setColourId(e.target.value); navigate(1, { colourId: e.target.value }); }} className="w-[150px]" aria-label="Filter by colour">
              <option value="">All colours</option>
              {meta.colours.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <Select value={stock} onChange={(e) => { setStock(e.target.value); navigate(1, { stock: e.target.value }); }} className="w-[190px]" aria-label="Stock filter">
              <option value="">All stock levels</option>
              <option value="low">Low stock only</option>
              <option value="out">Out of stock only</option>
            </Select>
            <Button type="submit" variant="secondary">Search</Button>
            {search || stock || categoryId || colourId ? <Button type="button" variant="ghost" onClick={() => { setSearch(''); setStock(''); setCategoryId(''); setColourId(''); router.push('/variants'); }}>Clear</Button> : null}
          </form>
        </CardContent>
      </Card>

      <div className="table-wrap">
        {initial.items.length === 0 ? (
          <EmptyState icon={Barcode} title="No variants found" description="Try a different search or add a variant to an existing product." />
        ) : (
          <table className="data-table [&_th]:px-2 [&_td]:px-2">
            <thead>
              <tr>
                <SortTh k="sku" label="SKU / Barcode" />
                <SortTh k="productName" label="Product" />
                <th>Colour / Size</th>
                <th>Location</th>
                <SortTh k="onHand" label="On hand" className="text-right" />
                <SortTh k="reserved" label="Reserved" className="text-right" />
                <SortTh k="available" label="Available" className="text-right" />
                <SortTh k="reorderLevel" label="Reorder" className="text-right" />
                <th>Status</th>
                <th className="whitespace-nowrap text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((v) => (
                <tr key={v.id}>
                  <td>
                    <ProductQuickView variantId={v.id}><Link href={`/variants/${v.id}`} className="font-mono text-xs font-bold text-ink hover:underline">{v.sku}</Link></ProductQuickView>
                    <p className="mt-0.5 break-all text-[11px] text-neutral-500">Barcode: {v.barcodeValue}{v.gtin ? ` · GTIN ${v.gtin}` : ''}</p>
                  </td>
                  <td><div className="min-w-[110px]"><ProductQuickView variantId={v.id}><Link href={`/products/${v.productId}`} className="font-semibold hover:underline">{v.productName}</Link></ProductQuickView><p className="text-xs text-neutral-500"><ProductQuickView variantId={v.id}>{v.category} · Design {v.designCode}</ProductQuickView></p></div></td>
                  <td className="whitespace-nowrap">{v.colour}<br /><span className="text-xs text-neutral-500">{v.size}</span></td>
                  <td className="whitespace-nowrap text-xs">{v.location ?? <span className="text-neutral-400">Not assigned</span>}</td>
                  <td className="text-right font-semibold tabular-nums">{v.onHand}</td>
                  <td className="text-right tabular-nums">{v.reserved}</td>
                  <td className="text-right font-semibold tabular-nums">{v.available}</td>
                  <td className="text-right tabular-nums">{v.reorderLevel}</td>
                  <td>
                    {!v.isActive ? <Badge variant="muted" className="whitespace-nowrap">Inactive</Badge> : v.available <= 0 ? <Badge variant="danger" className="whitespace-nowrap">Out of stock</Badge> : v.available <= v.reorderLevel ? <Badge variant="warning" className="whitespace-nowrap">Low stock</Badge> : <Badge variant="success" className="whitespace-nowrap">In stock</Badge>}
                  </td>
                  <td>
                    <div className="flex justify-end gap-1">
                      <Link href={`/barcodes?search=${encodeURIComponent(v.sku)}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-100" title="Open in barcode generator"><Barcode className="h-3.5 w-3.5" /> Label</Link>
                      {canWrite ? <Button size="icon" variant="ghost" onClick={() => { setEditing(v); setFormOpen(true); }} aria-label={`Edit ${v.sku}`} title="Edit"><Pencil /></Button> : null}
                      {canDelete ? <Button size="icon" variant="ghost" onClick={() => setArchiving(v)} aria-label={`Archive ${v.sku}`} title="Archive"><Trash2 className="text-red-600" /></Button> : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-neutral-500">
        <span>Showing {initial.items.length === 0 ? 0 : (initial.page - 1) * initial.pageSize + 1}–{Math.min(initial.page * initial.pageSize, initial.total)} of {initial.total} variants</span>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" disabled={initial.page <= 1} onClick={() => navigate(initial.page - 1)}>Previous</Button>
          <span className="text-xs">Page {initial.page} of {pages}</span>
          <Button size="sm" variant="secondary" disabled={initial.page >= pages} onClick={() => navigate(initial.page + 1)}>Next</Button>
        </div>
      </div>

      {formOpen ? <VariantFormDialog key={editing?.id ?? 'new'} open={formOpen} variant={editing} meta={meta} canEditSku={canEditSku} onClose={() => setFormOpen(false)} onSaved={(msg) => { toast(msg, 'success'); setFormOpen(false); router.refresh(); }} /> : null}

      <Dialog open={Boolean(archiving)} onClose={() => setArchiving(null)} title="Archive SKU?" description="The SKU is hidden from lists and new orders. Stock and ledger history are kept." size="sm"
        footer={<><Button variant="secondary" onClick={() => setArchiving(null)}>Cancel</Button><Button variant="destructive" loading={busy} onClick={archive}><Trash2 className="text-red-600" /> Archive SKU</Button></>}>
        <p className="text-sm text-neutral-700"><span className="font-mono font-semibold">{archiving?.sku}</span> has {archiving?.onHand ?? 0} units on hand and {archiving?.reserved ?? 0} reserved. Archiving is allowed only at zero stock with no open orders.</p>
      </Dialog>
    </div>
  );
}

function VariantFormDialog({ open, variant, meta, canEditSku, onClose, onSaved }: { open: boolean; variant: VariantRow | null; meta: Meta; canEditSku: boolean; onClose: () => void; onSaved: (message: string) => void }) {
  const isEdit = Boolean(variant);
  const firstProduct = meta.products[0];
  const [productId, setProductId] = React.useState(variant?.productId ?? firstProduct?.id ?? '');
  const [colourId, setColourId] = React.useState(variant?.colourId ?? meta.colours[0]?.id ?? '');
  const [sizeId, setSizeId] = React.useState(variant?.sizeId ?? meta.sizes[0]?.id ?? '');
  const [sku, setSku] = React.useState(variant?.sku ?? '');
  const [costPrice, setCostPrice] = React.useState(variant ? String(variant.costPrice) : firstProduct ? String(firstProduct.costPrice) : '');
  const [sellingPrice, setSellingPrice] = React.useState(variant ? String(variant.sellingPrice) : firstProduct ? String(firstProduct.sellingPrice) : '');
  const [mrp, setMrp] = React.useState(variant?.mrp != null ? String(variant.mrp) : firstProduct ? String(firstProduct.mrp) : '');
  const [reorderLevel, setReorderLevel] = React.useState(variant ? String(variant.reorderLevel) : '5');
  const [openingStock, setOpeningStock] = React.useState('0');
  const [weightGrams, setWeightGrams] = React.useState(variant?.weightGrams != null ? String(variant.weightGrams) : '');
  const [locationId, setLocationId] = React.useState(variant?.locationId ?? '');
  const [gtin, setGtin] = React.useState(variant?.gtin ?? '');
  const [imageUrl, setImageUrl] = React.useState(variant?.imageUrl ?? '');
  const [isActive, setIsActive] = React.useState(variant?.isActive ?? true);
  const [preview, setPreview] = React.useState('');
  const [error, setError] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  const product = meta.products.find((p) => p.id === productId);

  async function previewSku() {
    try {
      const res = await apiFetch<{ sku: string }>('/api/variants/sku-preview', { method: 'POST', json: { productId, colourId, sizeId } });
      setPreview(res.sku); setSku(res.sku); setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not generate SKU preview.'); }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('');
    const payload: Record<string, unknown> = {
      colourId, sizeId, costPrice: Number(costPrice), sellingPrice: Number(sellingPrice), mrp: Number(mrp),
      reorderLevel: Number(reorderLevel), weightGrams: weightGrams === '' ? null : Number(weightGrams), locationId: locationId || null,
      gtin: gtin || null, imageUrl: imageUrl || null,
    };
    if (!isEdit) {
      payload.productId = productId; payload.openingStock = Number(openingStock) || 0;
      if (sku.trim()) payload.sku = sku.trim();
    } else {
      payload.isActive = isActive;
      if (canEditSku) payload.sku = sku.trim();
    }
    setSaving(true);
    try {
      if (isEdit) { await apiFetch(`/api/variants/${variant!.id}`, { method: 'PUT', json: payload }); onSaved(`${sku || variant!.sku} updated.`); }
      else { const res = await apiFetch<{ variant: { sku: string } }>('/api/variants', { method: 'POST', json: payload }); onSaved(`Variant ${res.variant.sku} created with a Code 128 barcode.`); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save variant.'); } finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onClose={onClose} title={isEdit ? `Edit ${variant?.sku}` : 'Add product variant'} description={isEdit ? 'Editing colour, size or prices never changes the SKU automatically.' : 'SKU and Code 128 barcode are generated automatically when SKU is left blank.'} size="lg">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          {!isEdit ? (
            <Field label="Product" htmlFor="v-product" className="sm:col-span-2">
              <Select id="v-product" required value={productId} onChange={(e) => {
                setProductId(e.target.value);
                const p = meta.products.find((x) => x.id === e.target.value);
                if (p) { setCostPrice(String(p.costPrice)); setSellingPrice(String(p.sellingPrice)); setMrp(String(p.mrp)); }
                setPreview('');
              }}>
                {meta.products.map((p) => <option key={p.id} value={p.id}>{p.name} · Design {p.designCode} ({p.category.name})</option>)}
              </Select>
            </Field>
          ) : (
            <div className="sm:col-span-2 rounded-lg bg-neutral-50 px-3.5 py-2.5 text-sm"><span className="font-semibold">{variant!.productName}</span> <span className="text-neutral-500">· Design {variant!.designCode}</span></div>
          )}
          <Field label="Colour" htmlFor="v-colour"><Select id="v-colour" value={colourId} onChange={(e) => setColourId(e.target.value)}>{meta.colours.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="Shoe size" htmlFor="v-size"><Select id="v-size" value={sizeId} onChange={(e) => setSizeId(e.target.value)}>{meta.sizes.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>
          <Field label="SKU" htmlFor="v-sku" className="sm:col-span-2" hint={isEdit ? (canEditSku ? 'Administrator: you can edit the SKU before labels are printed. Barcode value follows the SKU.' : 'Only an administrator can edit an existing SKU.') : 'Leave blank to auto-generate, or type a custom SKU. Letters, numbers, dash, dot and underscore.'}>
            <div className="flex gap-2">
              <Input id="v-sku" value={sku} onChange={(e) => setSku(e.target.value.toUpperCase())} disabled={isEdit && !canEditSku} placeholder={preview || 'Auto-generated on save'} className="font-mono" />
              {!isEdit ? <Button type="button" variant="secondary" onClick={previewSku} disabled={!productId || !colourId || !sizeId}><Wand2 /> Preview</Button> : null}
            </div>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Field label="Cost price ₹" htmlFor="v-cost"><Input id="v-cost" required type="number" min="0" step="0.01" value={costPrice} onChange={(e) => setCostPrice(e.target.value)} /></Field>
          <Field label="Selling price ₹" htmlFor="v-sell"><Input id="v-sell" required type="number" min="0" step="0.01" value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} /></Field>
          <Field label="MRP ₹" htmlFor="v-mrp"><Input id="v-mrp" required type="number" min="0" step="0.01" value={mrp} onChange={(e) => setMrp(e.target.value)} /></Field>
          <Field label="Reorder level" htmlFor="v-reorder"><Input id="v-reorder" type="number" min="0" step="1" value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} /></Field>
          {!isEdit ? <Field label="Opening stock" htmlFor="v-opening" hint="Starting units for this SKU. Recorded as an OPENING movement."><Input id="v-opening" type="number" min="0" step="1" value={openingStock} onChange={(e) => setOpeningStock(e.target.value)} /></Field> : null}
          <Field label="Weight (grams)" htmlFor="v-weight"><Input id="v-weight" type="number" min="0" step="1" value={weightGrams} onChange={(e) => setWeightGrams(e.target.value)} placeholder={product ? 'Optional' : ''} /></Field>
          <Field label="Warehouse location" htmlFor="v-location"><Select id="v-location" value={locationId} onChange={(e) => setLocationId(e.target.value)}><option value="">Not assigned</option>{meta.locations.map((l) => <option key={l.id} value={l.id}>{formatLocation(l)}</option>)}</Select></Field>
          <Field label="GTIN for EAN-13 (optional)" htmlFor="v-gtin" hint="Only a legitimately allocated 13-digit GTIN."><Input id="v-gtin" value={gtin} onChange={(e) => setGtin(e.target.value.replace(/\D/g, '').slice(0, 13))} placeholder="13 digits" className="font-mono" /></Field>
          <Field label="Variant image URL (optional)" htmlFor="v-image"><Input id="v-image" type="url" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://…" /></Field>
        </div>
        {isEdit ? <label className="flex items-center gap-2 text-sm font-medium"><Checkbox checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> SKU is active (available for new orders)</label> : null}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={saving}>{isEdit ? 'Save changes' : 'Create variant'}</Button></div>
      </form>
    </Dialog>
  );
}
