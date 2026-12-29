'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Download, FileSpreadsheet, Pencil, Plus, Ruler, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import { FilterBar, SearchInput } from '@/components/ui/filters';
import { useToast } from '@/components/ui/toast';
import { ProductQuickView } from '@/components/product-quick-view';
import { apiFetch, apiUpload } from '@/lib/client';
import { formatLocation } from '@/lib/location';
import { cn, formatCurrency } from '@/lib/utils';
import { useSortable } from '@/lib/use-sortable';
import { useSortHeader } from '@/components/ui/table-sort';
import { CostBreakdownFields, costBreakdownStrings, type CostBreakdownStrings } from '@/components/cost-breakdown-fields';
import { COST_COMPONENTS } from '@/lib/cost-breakdown';

interface ProductRow {
  id: string; productCode: string; aliasName: string | null; name: string; designCode: string; brand: string; description: string | null; imageUrl: string | null;
  categoryId: string; categoryName: string; manufacturerId: string | null; manufacturerName: string | null; costPrice: number; sellingPrice: number; mrp: number; hsnCode: string; gstRate: number;
  isActive: boolean; variantCount: number; activeVariantCount: number; totalStock: number; availableStock: number;
  actualCost: number; transportCost: number; transferCost: number; boxCost: number; polytheneCost: number; paperCost: number; barcodePrinterCost: number; barcodeReaderCost: number; barcodePaperCost: number; otherCost: number;
}
interface Meta {
  categories: { id: string; name: string; code: string }[];
  manufacturers: { id: string; name: string }[];
  colours: { id: string; name: string; code: string }[];
  sizes: { id: string; label: string; sortOrder: number }[];
  locations: { id: string; code: string; rack: string | null; shelf: string | null; bin: string | null; warehouse: { code: string } }[];
}
interface ListData { items: ProductRow[]; total: number; page: number; pageSize: number; search: string; categoryId: string; manufacturerId: string; active: string }

export function ProductsClient({ initial, meta, canWrite, canDelete }: { initial: ListData; meta: Meta; canWrite: boolean; canDelete: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [search, setSearch] = React.useState(initial.search);
  const [categoryId, setCategoryId] = React.useState(initial.categoryId);
  const [manufacturerId, setManufacturerId] = React.useState(initial.manufacturerId);
  const [active, setActive] = React.useState(initial.active);
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<ProductRow | null>(null);
  const [importOpen, setImportOpen] = React.useState(false);
  const [archiving, setArchiving] = React.useState<ProductRow | null>(null);
  const [archiveBusy, setArchiveBusy] = React.useState(false);
  const [items, setItems] = React.useState(initial.items);

  React.useEffect(() => { setItems(initial.items); }, [initial.items]);

  function navigate(page = 1, next?: { search?: string; categoryId?: string; manufacturerId?: string; active?: string }) {
    const s = next?.search ?? search;
    const c = next?.categoryId ?? categoryId;
    const m = next?.manufacturerId ?? manufacturerId;
    const a = next?.active ?? active;
    const params = new URLSearchParams();
    if (s) params.set('search', s);
    if (c) params.set('categoryId', c);
    if (m) params.set('manufacturerId', m);
    if (a) params.set('active', a);
    if (page > 1) params.set('page', String(page));
    router.push(`/products${params.toString() ? `?${params.toString()}` : ''}`);
  }

  async function archive() {
    if (!archiving) return;
    const target = archiving;
    setArchiveBusy(true);
    // Optimistic removal from the list.
    setItems((prev) => prev.filter((p) => p.id !== target.id));
    try {
      await apiFetch(`/api/products/${target.id}`, { method: 'DELETE' });
      toast(`${target.name} archived.`, 'success');
      setArchiving(null);
      router.refresh();
    } catch (e) {
      // Revert on failure.
      setItems((prev) => [target, ...prev]);
      toast(e instanceof Error ? e.message : 'Could not archive product.', 'error');
    } finally {
      setArchiveBusy(false);
    }
  }

  const { sortKey, sortDir, toggle, sorted } = useSortable(items, 'name', 'asc');

  const SortTh = useSortHeader(sortKey, sortDir, toggle);

  const pages = Math.max(1, Math.ceil(initial.total / initial.pageSize));

  return (
    <div>
      <PageHeader
        title="Products"
        description="Footwear designs with pricing, GST and variant counts. Each colour and size combination becomes an independent SKU."
        actions={
          <>
            <Link href="/size-chart" className="inline-flex"><Button variant="secondary"><Ruler /> Size chart</Button></Link>
            <Button variant="secondary" onClick={() => setImportOpen(true)} disabled={!canWrite}><Upload /> Import CSV / Excel</Button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- API file download, not a page */}
            <a href="/api/products/export" className="inline-flex"><Button variant="secondary"><Download /> Export CSV</Button></a>
            {canWrite ? <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus /> New product</Button> : null}
          </>
        }
      />

      <FilterBar onSubmit={(e) => { e.preventDefault(); navigate(1); }}>
        <SearchInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, design code, product ID or SKU" aria-label="Search products" />
        <Select value={categoryId} onChange={(e) => { setCategoryId(e.target.value); navigate(1, { categoryId: e.target.value }); }} className="w-[150px]" aria-label="Filter by category">
          <option value="">All categories</option>
          {meta.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Select value={manufacturerId} onChange={(e) => { setManufacturerId(e.target.value); navigate(1, { manufacturerId: e.target.value }); }} className="w-[170px]" aria-label="Filter by manufacturer">
          <option value="">All manufacturers</option>
          {meta.manufacturers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </Select>
        <Select value={active} onChange={(e) => { setActive(e.target.value); navigate(1, { active: e.target.value }); }} className="w-[140px]" aria-label="Filter by status">
          <option value="">All statuses</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </Select>
        <Button type="submit" variant="secondary">Search</Button>
        {search || categoryId || manufacturerId || active ? <Button type="button" variant="ghost" onClick={() => { setSearch(''); setCategoryId(''); setManufacturerId(''); setActive(''); router.push('/products'); }}>Clear</Button> : null}
      </FilterBar>

      <div className="table-wrap">
        {items.length === 0 ? (
                    <EmptyState icon={FileSpreadsheet} title="No products found" description={search || categoryId || manufacturerId || active ? 'Change the filters or clear the search.' : 'Create your first footwear design or import a CSV / Excel file.' } action={canWrite ? <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus /> New product</Button> : undefined} />
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Image</th>
                <SortTh k="name" label="Product" />
                <SortTh k="designCode" label="Design" />
                <SortTh k="categoryName" label="Category" />
                <SortTh k="manufacturerName" label="Manufacturer" />
                <SortTh k="sellingPrice" label="Selling / MRP" className="text-right" />
                <SortTh k="actualCost" label="Actual cost" className="text-right" />
                <th>HSN / GST</th>
                <SortTh k="variantCount" label="Variants" className="text-right" />
                <SortTh k="totalStock" label="Stock" className="text-right" />
                <SortTh k="isActive" label="Status" />
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((p) => (
                <tr key={p.id}>
                  <td>
                    <ProductQuickView productId={p.id}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- product images can be any uploaded or external URL */}
                      {p.imageUrl ? <img src={p.imageUrl} alt={p.name} className="h-10 w-10 rounded-lg object-cover" loading="lazy" decoding="async" /> : <div className="h-10 w-10 rounded-lg bg-neutral-100" />}
                    </ProductQuickView>
                  </td>
                  <td>
                    <div className="min-w-[200px]">
                      <p className="font-semibold text-ink"><ProductQuickView productId={p.id}><Link href={`/products/${p.id}`} className="hover:underline">{p.name}</Link></ProductQuickView></p>
                      <p className="text-xs text-neutral-500"><ProductQuickView productId={p.id}>{p.productCode}</ProductQuickView>{p.aliasName ? <> · alias {p.aliasName}</> : null} · {p.brand}</p>
                    </div>
                  </td>
                  <td className="font-mono text-xs font-semibold">{p.designCode}</td>
                  <td>{p.categoryName}</td>
                  <td>{p.manufacturerName ?? <span className="text-neutral-400">—</span>}</td>
                  <td className="text-right tabular-nums"><span className="font-semibold">{formatCurrency(p.sellingPrice)}</span><br /><span className="text-xs text-neutral-500">MRP {formatCurrency(p.mrp)}</span></td>
                  <td className="text-right tabular-nums"><span className="font-semibold">{formatCurrency(p.actualCost)}</span>{p.actualCost !== p.costPrice ? <><br /><span className="text-xs text-neutral-500">Base {formatCurrency(p.costPrice)}</span></> : null}</td>
                  <td className="text-xs">{p.hsnCode} · {p.gstRate}%</td>
                  <td className="text-right tabular-nums"><Link href={`/variants?search=${encodeURIComponent(p.name)}`} className="font-semibold hover:underline" title="Open product variants">{p.variantCount}</Link> <span className="text-xs text-neutral-500">({p.activeVariantCount} on)</span></td>
                  <td className="text-right tabular-nums"><span className="font-semibold">{p.totalStock}</span><br /><span className="text-xs text-neutral-500">{p.availableStock} available</span></td>
                  <td><Badge variant={p.isActive ? 'success' : 'muted'}>{p.isActive ? 'Active' : 'Inactive'}</Badge></td>
                  <td>
                    <div className="flex justify-end gap-1">
                      {canWrite ? <Button size="sm" variant="ghost" onClick={() => { setEditing(p); setFormOpen(true); }} title="Edit product"><Pencil /> Edit</Button> : null}
                      {canDelete ? <Button size="icon" variant="ghost" onClick={() => setArchiving(p)} title="Archive product" aria-label={`Archive ${p.name}`}><Trash2 className="text-red-600" /></Button> : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-neutral-500">
        <span>Showing {initial.items.length === 0 ? 0 : (initial.page - 1) * initial.pageSize + 1}–{Math.min(initial.page * initial.pageSize, initial.total)} of {initial.total} products</span>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" disabled={initial.page <= 1} onClick={() => navigate(initial.page - 1)}>Previous</Button>
          <span className="text-xs">Page {initial.page} of {pages}</span>
          <Button size="sm" variant="secondary" disabled={initial.page >= pages} onClick={() => navigate(initial.page + 1)}>Next</Button>
        </div>
      </div>

      {formOpen ? (
        <ProductFormDialog
          key={editing?.id ?? 'new'}
          open={formOpen}
          product={editing}
          meta={meta}
          onClose={() => setFormOpen(false)}
          onSaved={(msg) => { toast(msg, 'success'); setFormOpen(false); router.refresh(); }}
        />
      ) : null}

      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} onImported={() => router.refresh()} />

      <Dialog
        open={Boolean(archiving)}
        onClose={() => setArchiving(null)}
        title="Archive product?"
        description="The product and its SKUs are hidden from new orders and lists. Stock and history are kept for audit."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setArchiving(null)}>Cancel</Button>
            <Button variant="destructive" loading={archiveBusy} onClick={archive}><Trash2 /> Archive product</Button>
          </>
        }
      >
        <p className="text-sm text-neutral-700"><span className="font-semibold">{archiving?.name}</span> has {archiving?.totalStock ?? 0} units on hand. Archiving is allowed only when all SKUs have zero stock and no open orders.</p>
      </Dialog>
    </div>
  );
}

function ProductFormDialog({ open, product, meta, onClose, onSaved }: { open: boolean; product: ProductRow | null; meta: Meta; onClose: () => void; onSaved: (message: string) => void }) {
  const isEdit = Boolean(product);
  const [form, setForm] = React.useState({
    name: product?.name ?? '', designCode: product?.designCode ?? '', categoryId: product?.categoryId ?? meta.categories[0]?.id ?? '',
    manufacturerId: product?.manufacturerId ?? '',
    brand: product?.brand ?? 'ZIVBELLE', description: product?.description ?? '', imageUrl: product?.imageUrl ?? '',
    costPrice: product ? String(product.costPrice) : '', sellingPrice: product ? String(product.sellingPrice) : '', mrp: product ? String(product.mrp) : '',
    hsnCode: product?.hsnCode ?? '6402', gstRate: product ? String(product.gstRate) : '5', isActive: product?.isActive ?? true,
  });
  const [breakdown, setBreakdown] = React.useState<CostBreakdownStrings>(() => costBreakdownStrings(product ?? {}));
  const [imageFile, setImageFile] = React.useState<File | null>(null);
  const [imagePreview, setImagePreview] = React.useState<string | null>(product?.imageUrl ?? null);
  const [colourIds, setColourIds] = React.useState<string[]>([]);
  const [sizeIds, setSizeIds] = React.useState<string[]>([]);
  const [reorderLevel, setReorderLevel] = React.useState('5');
  const [openingStock, setOpeningStock] = React.useState('0');
  const [locationId, setLocationId] = React.useState('');
  const [error, setError] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  const set = (k: keyof typeof form, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));
  const toggle = (list: string[], id: string, setter: (v: string[]) => void) => setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const comboCount = colourIds.length * sizeIds.length;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!isEdit && comboCount === 0) { setError('Select at least one colour and one size to create variants. You can also add variants later from Product Variants.'); return; }
    let imageUrl = form.imageUrl || null;
    if (imageFile) {
      const uploaded = await apiUpload<{ url: string }>('/api/products/image', imageFile);
      imageUrl = uploaded.url;
    }
    const payload: Record<string, unknown> = {
      name: form.name, designCode: form.designCode, categoryId: form.categoryId, manufacturerId: form.manufacturerId || null, brand: form.brand, description: form.description || null,
      imageUrl, costPrice: Number(form.costPrice), sellingPrice: Number(form.sellingPrice), mrp: Number(form.mrp),
      hsnCode: form.hsnCode, gstRate: Number(form.gstRate), isActive: form.isActive,
    };
    const breakdownCosts = Object.fromEntries(COST_COMPONENTS.map(({ key }) => [key, Number(breakdown[key] || 0)]));
    Object.assign(payload, breakdownCosts);
    if (!isEdit) {
      payload.variants = colourIds.flatMap((colourId) => sizeIds.map((sizeId) => ({
        colourId, sizeId, sellingPrice: Number(form.sellingPrice), mrp: Number(form.mrp),
        reorderLevel: Number(reorderLevel) || 0, openingStock: Number(openingStock) || 0, locationId: locationId || null,
      })));
    }
    if (![payload.costPrice, payload.sellingPrice, payload.mrp, payload.gstRate, ...Object.values(breakdownCosts)].every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)) {
      setError('Enter valid non-negative numbers for cost price, breakdown, selling price, MRP and GST.'); return;
    }
    setSaving(true);
    try {
      if (isEdit) {
        await apiFetch(`/api/products/${product!.id}`, { method: 'PUT', json: payload });
        onSaved('Product updated. Existing SKUs and barcodes were not changed.');
      } else {
        await apiFetch('/api/products', { method: 'POST', json: payload });
        onSaved(`Product created with ${comboCount} variant${comboCount === 1 ? '' : 's'} and unique SKUs.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save product.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={isEdit ? 'Edit product' : 'New product'} description={isEdit ? 'Product edits never change existing SKUs or barcodes.' : 'Add a footwear design. Selected colours × sizes create one variant each.'} size="lg">
      <form onSubmit={submit} className="space-y-5">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Product name" htmlFor="p-name" className="sm:col-span-2"><Input id="p-name" required value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Women's Casual Flats" /></Field>
          <Field label="Design code" htmlFor="p-design" hint="Used in SKU, for example 101 → ZB-FL-101-BLK-05."><Input id="p-design" required value={form.designCode} onChange={(e) => set('designCode', e.target.value.toUpperCase())} placeholder="101" /></Field>
          <Field label="Category" htmlFor="p-category"><Select id="p-category" required value={form.categoryId} onChange={(e) => set('categoryId', e.target.value)}>{meta.categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}</Select></Field>
          <Field label="Manufacturer" htmlFor="p-manufacturer"><Select id="p-manufacturer" value={form.manufacturerId} onChange={(e) => set('manufacturerId', e.target.value)}><option value="">Not set</option>{meta.manufacturers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>
          <Field label="Brand" htmlFor="p-brand"><Input id="p-brand" value={form.brand} onChange={(e) => set('brand', e.target.value)} /></Field>
          <Field label="Product image" htmlFor="p-image" className="sm:col-span-2">
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- preview of local or external product image */}
              {imagePreview || form.imageUrl ? <img src={imagePreview || form.imageUrl || ''} alt="Product" className="h-16 w-16 rounded-lg border border-neutral-200 object-cover" loading="lazy" decoding="async" /> : <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-dashed border-neutral-300 bg-neutral-50 text-xs text-neutral-400">No image</div>}
              <div className="flex-1 space-y-2">
                <Input id="p-image" type="text" value={form.imageUrl} onChange={(e) => { set('imageUrl', e.target.value); setImagePreview(e.target.value || null); }} placeholder="https://… or /products/image.jpg" />
                <input type="file" accept="image/*" onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setImageFile(file);
                  if (file) setImagePreview(URL.createObjectURL(file));
                }} className="block w-full text-xs text-neutral-600 file:mr-2 file:rounded-md file:border-0 file:bg-ink file:px-2 file:py-1 file:text-xs file:font-semibold file:text-white" />
              </div>
            </div>
          </Field>
          <Field label="Description (optional)" htmlFor="p-desc" className="sm:col-span-2"><Textarea id="p-desc" value={form.description} onChange={(e) => set('description', e.target.value)} rows={2} /></Field>
        </div>

        <fieldset>
          <legend className="mb-2 text-xs font-semibold uppercase tracking-wider text-neutral-500">Pricing & tax</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Field label="Cost price ₹" htmlFor="p-cost"><Input id="p-cost" required type="number" min="0" step="0.01" value={form.costPrice} onChange={(e) => set('costPrice', e.target.value)} /></Field>
            <Field label="Selling price ₹" htmlFor="p-sell"><Input id="p-sell" required type="number" min="0" step="0.01" value={form.sellingPrice} onChange={(e) => { const value = e.target.value; setForm((f) => ({ ...f, sellingPrice: value, mrp: f.mrp === '' || f.mrp === f.sellingPrice ? value : f.mrp })); }} /></Field>
            <Field label="MRP ₹" htmlFor="p-mrp"><Input id="p-mrp" required type="number" min="0" step="0.01" value={form.mrp} onChange={(e) => set('mrp', e.target.value)} /></Field>
            <Field label="HSN code" htmlFor="p-hsn"><Input id="p-hsn" required value={form.hsnCode} onChange={(e) => set('hsnCode', e.target.value)} /></Field>
            <Field label="GST %" htmlFor="p-gst"><Input id="p-gst" required type="number" min="0" max="28" step="0.01" value={form.gstRate} onChange={(e) => set('gstRate', e.target.value)} /></Field>
          </div>
        </fieldset>

        <CostBreakdownFields
          idPrefix="p-cost"
          values={breakdown}
          onChange={(key, value) => setBreakdown((b) => ({ ...b, [key]: value }))}
          baseCost={Number(form.costPrice) || 0}
          summaryLabel="Actual cost"
        />

        {isEdit ? (
          <label className="flex items-center gap-2 text-sm font-medium"><Checkbox checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} /> Product is active (available for new orders)</label>
        ) : (
          <fieldset className="rounded-xl border border-neutral-200 bg-neutral-50/60 p-4">
            <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-neutral-600">Variants to create</legend>
            <p className="mb-3 text-xs text-neutral-500">SKUs follow <span className="font-mono">ZB-CATEGORY-DESIGN-COLOUR-SIZE</span> using the rules in Users &amp; Settings. You can edit a SKU later (administrator only, before labels are printed).</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="field-label">Colours {colourIds.length ? <span className="font-normal normal-case text-neutral-500">({colourIds.length} selected)</span> : null}</p>
                <div className="flex flex-wrap gap-1.5">
                  {meta.colours.map((c) => (
                    <button type="button" key={c.id} onClick={() => toggle(colourIds, c.id, setColourIds)} className={cn('rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors', colourIds.includes(c.id) ? 'border-ink bg-ink text-white' : 'border-neutral-300 bg-white text-neutral-700 hover:border-neutral-500')}>{c.name}</button>
                  ))}
                </div>
              </div>
              <div>
                <p className="field-label">Shoe sizes {sizeIds.length ? <span className="font-normal normal-case text-neutral-500">({sizeIds.length} selected)</span> : null}</p>
                <div className="flex flex-wrap gap-1.5">
                  {meta.sizes.map((s) => (
                    <button type="button" key={s.id} onClick={() => toggle(sizeIds, s.id, setSizeIds)} className={cn('rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors', sizeIds.includes(s.id) ? 'border-ink bg-ink text-white' : 'border-neutral-300 bg-white text-neutral-700 hover:border-neutral-500')}>{s.label}</button>
                  ))}
                </div>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Field label="Opening stock per SKU" htmlFor="p-open" hint="Starting units for every variant created. Record as an OPENING movement."><Input id="p-open" type="number" min="0" step="1" value={openingStock} onChange={(e) => setOpeningStock(e.target.value)} /></Field>
              <Field label="Reorder level" htmlFor="p-reorder"><Input id="p-reorder" type="number" min="0" step="1" value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} /></Field>
              <Field label="Warehouse location" htmlFor="p-loc"><Select id="p-loc" value={locationId} onChange={(e) => setLocationId(e.target.value)}><option value="">Not assigned</option>{meta.locations.map((l) => <option key={l.id} value={l.id}>{formatLocation(l)}</option>)}</Select></Field>
            </div>
            <p className="mt-3 text-sm font-semibold text-ink">{comboCount > 0 ? `${comboCount} variant${comboCount === 1 ? '' : 's'} will be created: ${colourIds.length} colour${colourIds.length === 1 ? '' : 's'} × ${sizeIds.length} size${sizeIds.length === 1 ? '' : 's'}.` : 'Select colours and sizes to create variants.'}</p>
            <p className="mt-1 text-xs text-neutral-500">Opening stock is recorded as an OPENING stock movement, not written directly to the balance.</p>
          </fieldset>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={saving}>{isEdit ? 'Save changes' : 'Create product'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

interface ImportSummary { totalRows: number; createdProducts: number; createdVariants: number; skipped: number; errors: { row: number; message: string }[] }

function ImportDialog({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: () => void }) {
  const { toast } = useToast();
  const [file, setFile] = React.useState<File | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<ImportSummary | null>(null);
  const [error, setError] = React.useState('');
  const inputRef = React.useRef<HTMLInputElement>(null);

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) { setError('Choose a CSV or XLSX file first.'); return; }
    setBusy(true); setError(''); setResult(null);
    try {
      const res = await apiUpload<ImportSummary>('/api/products/import', file);
      setResult(res);
      if (res.createdVariants > 0) { toast(`Imported ${res.createdVariants} variants across ${res.createdProducts} new products.`, 'success'); onImported(); }
      else if (res.errors.length) setError('No variants were imported. Check the errors below.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setBusy(false);
    }
  }

  function close() { setFile(null); setResult(null); setError(''); if (inputRef.current) inputRef.current.value = ''; onClose(); }

  return (
    <Dialog open={open} onClose={close} title="Import products and variants" description="Upload a CSV or Excel (.xlsx) file. One row creates one variant." size="lg">
      <form onSubmit={upload} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Alert variant="info" title="File format">
          Columns: productName, designCode, category, brand, description, colour, size, sku (optional), costPrice, sellingPrice, mrp, hsnCode, gstRate, stockQty, reorderLevel, weightGrams. Rows with the same design code and category are grouped into one product. Empty SKU cells are generated automatically. Unknown colours/sizes are created automatically.
        </Alert>
        <div className="flex flex-wrap items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- API file download, not a page */}
          <a href="/api/products/import/template" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink underline underline-offset-2"><Download className="h-4 w-4" /> Download CSV template</a>
        </div>
        <div>
          <label htmlFor="product-import-file" className="field-label">CSV or XLSX file (max 5 MB, 2000 rows)</label>
          <input ref={inputRef} id="product-import-file" type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-3 py-3 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-ink file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white" />
        </div>
        {result ? (
          <div className="rounded-xl border border-neutral-200 p-4">
            <p className="text-sm font-semibold">Import result</p>
            <p className="mt-1 text-sm text-neutral-600">{result.createdProducts} new products, {result.createdVariants} variants created, {result.skipped} rows skipped, {result.totalRows} data rows read.</p>
            {result.errors.length ? (
              <div className="mt-3 max-h-48 overflow-y-auto rounded-lg border border-red-200 bg-red-50 p-2.5">
                <ul className="space-y-1 text-xs text-red-800">{result.errors.map((er, i) => <li key={i}>Row {er.row}: {er.message}</li>)}</ul>
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={close}>Close</Button>
          <Button type="submit" loading={busy} disabled={!file}><Upload /> Import file</Button>
        </div>
      </form>
    </Dialog>
  );
}
