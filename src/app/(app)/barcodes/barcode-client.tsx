'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { Barcode as BarcodeIcon, CheckSquare, Download, FileDown, Printer, QrCode, Search, Square, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import type { LabelData } from '@/components/barcode/product-label';
import { apiFetch, downloadFrom } from '@/lib/client';
import { cn } from '@/lib/utils';
import { ProductQuickView } from '@/components/product-quick-view';
import { useSortable } from '@/lib/use-sortable';
import { useSortHeader, useFilterHeader } from '@/components/ui/table-sort';

const ProductLabel = dynamic(() => import('@/components/barcode/product-label').then((m) => m.ProductLabel), {
  ssr: false,
  loading: () => <div className="h-[25mm] w-[50mm] animate-pulse rounded border border-neutral-200 bg-neutral-100" />,
});

interface BarcodeInfo { format: string; value: string; printCount: number; lastPrintedAt: string | null }
interface Variant {
  id: string; sku: string; barcodeValue: string; gtin: string | null; productId: string; productName: string; designCode: string; category: string;
  colour: string; size: string; location: string | null; onHand: number; available: number; reorderLevel: number; isActive: boolean; mrp: number | null;
  barcodes: BarcodeInfo[];
}
interface SelectedItem { variant: Variant; quantity: number }
interface BulkRegisterItem { variantId?: string; sku?: string; quantity?: number; success: boolean; error?: string }
interface BulkRegisterResult { requestId: string; format: string; totalLabels: number; successful: number; failed: number; items: BulkRegisterItem[] }
type Format = 'CODE128' | 'EAN13' | 'QRCODE';

const FORMATS: { value: Format; label: string; hint: string }[] = [
  { value: 'CODE128', label: 'Code 128', hint: 'Default internal inventory barcode' },
  { value: 'EAN13', label: 'EAN-13', hint: 'Optional: needs a real 13-digit GTIN' },
  { value: 'QRCODE', label: 'QR Code', hint: 'Optional: internal product lookup' },
];

const MAX_LABELS = 2000;

export function BarcodeClient({ initialItems, initialSearch, initialPage, initialPageSize, total }: { initialItems: Variant[]; initialSearch: string; initialPage: number; initialPageSize: number; total: number }) {
  const router = useRouter();
  const { toast } = useToast();
  const [items, setItems] = React.useState<Variant[]>(initialItems);
  const [search, setSearch] = React.useState(initialSearch);
  const [page] = React.useState(initialPage);
  const [pageSize, setPageSize] = React.useState(initialPageSize);
  const [totalCount] = React.useState(total);
  const [selected, setSelected] = React.useState<Record<string, SelectedItem>>(() => {
    if (typeof window === 'undefined') return {};
    try { return JSON.parse(window.sessionStorage.getItem('ziv-barcode-selection') || '{}'); } catch { return {}; }
  });
  React.useEffect(() => {
    try { window.sessionStorage.setItem('ziv-barcode-selection', JSON.stringify(selected)); } catch {}
  }, [selected]);
  const [focusedId, setFocusedId] = React.useState<string>(initialItems[0]?.id ?? '');
  const [format, setFormat] = React.useState<Format>('CODE128');
  const [previewLabels, setPreviewLabels] = React.useState<LabelData[]>([]);
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [imgError, setImgError] = React.useState(false);
  const [dpi, setDpi] = React.useState<203 | 300>(300);
  const [orientation, setOrientation] = React.useState<'landscape' | 'portrait'>('landscape');

  const focused = items.find((v) => v.id === focusedId) ?? items[0] ?? null;
  const [colFilters, setColFilters] = React.useState<Record<string, string>>({});
  const { sortKey, sortDir, toggle, sorted: sortedItems } = useSortable(items, 'sku', 'asc');
  const displayItems = sortedItems.filter((v) => {
    const get = (k: string) => (colFilters[k] ?? '').trim().toLowerCase();
    if (get('sku') && !`${v.sku} ${v.productName}`.toLowerCase().includes(get('sku'))) return false;
    if (get('colour') && !`${v.colour} ${v.size}`.toLowerCase().includes(get('colour'))) return false;
    if (get('stock') && !`${v.available} ${v.onHand}`.toLowerCase().includes(get('stock'))) return false;
    if (get('printed') && !`${v.barcodes.find((b) => b.format === 'CODE128')?.printCount ?? 0}`.toLowerCase().includes(get('printed'))) return false;
    return true;
  });
  const selectedList = Object.values(selected);
  const totalLabels = selectedList.reduce((s, i) => s + i.quantity, 0);

  React.useEffect(() => {
    setImgError(false);
    if (format === 'EAN13' && focused && !focused.gtin) setFormat('CODE128');
  }, [focusedId, format, focused, items]);

  function navigate(nextPage: number, nextSearch = search, nextPageSize = pageSize) {
    const params = new URLSearchParams();
    if (nextSearch.trim()) params.set('search', nextSearch.trim());
    if (nextPage > 1) params.set('page', String(nextPage));
    if (nextPageSize !== 25) params.set('pageSize', String(nextPageSize));
    router.push(`/barcodes${params.toString() ? `?${params.toString()}` : ''}`);
  }

  async function runSearch(e?: React.FormEvent) {
    e?.preventDefault();
    navigate(1, search, pageSize);
  }

  function toggleSelected(v: Variant) {
    setSelected((prev) => {
      const next = { ...prev };
      if (next[v.id]) delete next[v.id];
      else next[v.id] = { variant: v, quantity: 1 };
      return next;
    });
  }

  function setQuantity(v: Variant, qty: number) {
    const q = Math.max(0, Math.min(1000, Math.trunc(Number(qty) || 0)));
    setSelected((prev) => {
      const next = { ...prev };
      if (q === 0) delete next[v.id];
      else next[v.id] = { variant: v, quantity: q };
      return next;
    });
  }

  function selectAllVisible() {
    setSelected((prev) => {
      const next = { ...prev };
      for (const v of items) if (!next[v.id]) next[v.id] = { variant: v, quantity: 1 };
      return next;
    });
  }

  function setFocused(v: Variant) {
    setFocusedId(v.id);
    setImgError(false);
  }

  function validateSelection(): SelectedItem[] | null {
    if (selectedList.length === 0) { toast('Select at least one variant first.', 'warning'); return null; }
    if (totalLabels > MAX_LABELS) { toast(`This job has ${totalLabels} labels. The limit is ${MAX_LABELS} labels per job. Reduce quantities.`, 'error'); return null; }
    return selectedList;
  }

  function expandLabels(list: SelectedItem[]): LabelData[] {
    const labels: LabelData[] = [];
    for (const { variant, quantity } of list) {
      const label = { sku: variant.sku, productName: variant.productName, colour: variant.colour, size: variant.size, mrp: variant.mrp };
      for (let i = 0; i < quantity; i += 1) labels.push(label);
    }
    return labels;
  }

  async function registerSelection(list: SelectedItem[]) {
    return apiFetch<BulkRegisterResult>('/api/barcodes/bulk-generate', {
      method: 'POST',
      json: { format: 'CODE128', items: list.map(({ variant, quantity }) => ({ variantId: variant.id, quantity })) },
    });
  }

  function partialFailureMessage(result: BulkRegisterResult, requested: number) {
    const failures = result.items.filter((item) => !item.success);
    if (result.failed === 0 && failures.length === 0) return null;
    const count = failures.length || result.failed;
    const shown = failures.slice(0, 3).map((item) => `${item.sku ?? item.variantId ?? 'unknown'}: ${item.error ?? 'Registration failed'}`).join('; ');
    const rest = count > 3 ? ` and ${count - 3} more` : '';
    const detail = shown ? ` ${shown}${rest}.` : '';
    return `Barcode registration failed for ${count} of ${requested} SKU${requested === 1 ? '' : 's'}.${detail}`;
  }

  function registeredOnly(list: SelectedItem[], result: BulkRegisterResult) {
    const ok = new Set(result.items.filter((item) => item.success && item.variantId).map((item) => item.variantId as string));
    return list.filter((item) => ok.has(item.variant.id));
  }

  async function openPreview() {
    const list = validateSelection();
    if (!list) return;
    setBusy('preview');
    try {
      const result = await registerSelection(list);
      const failure = partialFailureMessage(result, list.length);
      if (failure) {
        if (result.successful === 0) { toast(failure, 'error'); return; }
        toast(`${failure} Continuing with the ${result.successful} registered SKU${result.successful === 1 ? '' : 's'}.`, 'warning');
      }
      const active = registeredOnly(list, result);
      if (active.length === 0) return;
      const labels = expandLabels(active);
      setPreviewLabels(labels);
      setPreviewOpen(true);
      const activeIds = new Set(active.map((item) => item.variant.id));
      setItems((prev) => prev.map((v) => {
        if (!activeIds.has(v.id)) return v;
        const qty = selected[v.id]?.quantity ?? 0;
        if (!qty) return v;
        return { ...v, barcodes: v.barcodes.some((b) => b.format === 'CODE128') ? v.barcodes.map((b) => b.format === 'CODE128' ? { ...b, printCount: b.printCount + qty, lastPrintedAt: new Date().toISOString() } : b) : v.barcodes };
      }));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not prepare labels.', 'error');
    } finally { setBusy(null); }
  }

  async function downloadPdf() {
    const list = validateSelection();
    if (!list) return;
    setBusy('pdf');
    try {
      const result = await registerSelection(list);
      const failure = partialFailureMessage(result, list.length);
      if (failure) {
        if (result.successful === 0) { toast(failure, 'error'); return; }
        toast(`${failure} Continuing with the ${result.successful} registered SKU${result.successful === 1 ? '' : 's'}.`, 'warning');
      }
      const active = registeredOnly(list, result);
      if (active.length === 0) return;
      const labelCount = active.reduce((sum, item) => sum + item.quantity, 0);
      const sizeLabel = orientation === 'portrait' ? '25 × 50 mm' : '50 × 25 mm';
      await downloadFrom('/api/barcodes/pdf', { method: 'POST', json: { items: active.map(({ variant, quantity }) => ({ variantId: variant.id, quantity })), dpi, orientation } }, `zivbelle-product-labels-${orientation === 'portrait' ? '25x50' : '50x25'}mm-${orientation}.pdf`);
      toast(`Downloaded PDF with ${labelCount} label${labelCount === 1 ? '' : 's'} (${sizeLabel} pages, ${orientation}, ${dpi} DPI).`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'PDF download failed.', 'error');
    } finally { setBusy(null); }
  }

  async function downloadSingle(output: 'png' | 'svg' | 'pdf') {
    if (!focused) return;
    if (output === 'pdf' && format !== 'CODE128') { toast('The printable 50 × 25 mm PDF label uses Code 128 only. Switch to Code 128.', 'warning'); return; }
    setBusy(`single-${output}`);
    try {
      await apiFetch('/api/barcodes/generate', { method: 'POST', json: { variantId: focused.id, format, quantity: output === 'pdf' ? 1 : 0 } });
      const extra = output === 'pdf' ? `&orientation=${orientation}&dpi=${dpi}` : '';
      await downloadFrom(`/api/barcodes/${encodeURIComponent(focused.sku)}?symbology=${format.toLowerCase()}&output=${output}&download=1${extra}`, {}, `${focused.sku}-${format.toLowerCase()}.${output}`);
      toast(`Downloaded ${focused.sku} as ${output.toUpperCase()}.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Download failed.', 'error');
    } finally { setBusy(null); }
  }

  const previewUrl = focused && !(format === 'EAN13' && !focused.gtin)
    ? `/api/barcodes/${encodeURIComponent(focused.sku)}?symbology=${format.toLowerCase()}&output=png`
    : null;

  const SortTh = useSortHeader(sortKey, sortDir, toggle);
  const FilterTh = useFilterHeader(colFilters, setColFilters);

  return (
    <div>
      <PageHeader
        title="Barcode Generator"
        description="Generate Code 128 labels for shoe boxes (50 × 25 mm). EAN-13 and QR are optional for eligible variants."
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0">
          <Card className="mb-4">
            <CardContent className="px-4 py-3.5">
              <form onSubmit={runSearch} className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[220px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
                  <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by SKU, barcode or product name" className="pl-9" aria-label="Search variants for barcodes" />
                </div>
                <Button type="submit" variant="secondary">Search</Button>
                {search ? <Button type="button" variant="ghost" onClick={() => { setSearch(''); navigate(1, '', pageSize); }}>Clear</Button> : null}
              </form>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={selectAllVisible} disabled={items.length === 0}><CheckSquare /> Select all shown</Button>
                  <Button size="sm" variant="ghost" onClick={() => setSelected({})} disabled={selectedList.length === 0}><Trash2 /> Clear selection</Button>
                </div>
                <p className="text-xs text-neutral-500">{displayItems.length} variant{displayItems.length === 1 ? '' : 's'} shown · {selectedList.length} selected · {totalLabels} label{totalLabels === 1 ? '' : 's'}</p>
              </div>
            </CardContent>
          </Card>

          <div className="table-wrap">
            {displayItems.length === 0 ? (
              <EmptyState icon={BarcodeIcon} title="No variants found" description="Search by SKU, barcode or product name. Only active variants can be selected for new labels." />
            ) : (
              <table className="data-table">
                <thead>
                  <tr><th className="w-10"></th><SortTh k="sku" label="SKU / Product" /><SortTh k="colour" label="Colour / Size" /><SortTh k="available" label="Stock" className="text-right" /><SortTh k="barcodes" label="Printed" className="text-right" /><th className="w-[110px] text-right">Labels</th></tr>
                  <tr><th></th><FilterTh k="sku" placeholder="SKU" /><FilterTh k="colour" placeholder="Colour" /><FilterTh k="stock" placeholder="Stock" /><FilterTh k="printed" placeholder="Printed" /><th></th></tr>
                </thead>
                <tbody>
                  {displayItems.map((v) => {
                    const sel = selected[v.id];
                    const code128 = v.barcodes.find((b) => b.format === 'CODE128');
                    return (
                      <tr key={v.id} className={cn('cursor-pointer', focusedId === v.id && 'bg-neutral-50')} onClick={() => setFocused(v)}>
                        <td onClick={(e) => e.stopPropagation()}>
                          <button type="button" onClick={() => toggleSelected(v)} className="rounded p-1 text-neutral-700 hover:bg-neutral-100" aria-label={sel ? `Remove ${v.sku} from selection` : `Add ${v.sku} to selection`}>
                            {sel ? <CheckSquare className="h-5 w-5 text-ink" /> : <Square className="h-5 w-5 text-neutral-400" />}
                          </button>
                        </td>
                        <td>
                          <ProductQuickView variantId={v.id}><Link href={`/variants/${v.id}`} className="font-mono text-xs font-bold text-ink hover:underline">{v.sku}</Link></ProductQuickView>
                          <p className="mt-0.5 text-sm text-neutral-700"><ProductQuickView variantId={v.id}><Link href={`/products/${v.productId}`} className="hover:underline">{v.productName}</Link></ProductQuickView></p>
                        </td>
                        <td className="whitespace-nowrap text-sm">{v.colour}<br /><span className="text-xs text-neutral-500">{v.size}</span></td>
                        <td className="text-right tabular-nums"><span className="font-semibold">{v.available}</span><br /><span className="text-xs text-neutral-500">{v.onHand} on hand</span></td>
                        <td className="text-right tabular-nums text-sm">{code128?.printCount ?? 0}</td>
                        <td className="text-right" onClick={(e) => e.stopPropagation()}>
                          <Input type="number" min={0} max={1000} step={1} value={sel?.quantity ?? 0} onChange={(e) => setQuantity(v, Number(e.target.value))} className="ml-auto h-9 w-[84px] text-right" aria-label={`Label quantity for ${v.sku}`} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-neutral-500">
            <span>Showing {totalCount === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(page * pageSize, totalCount)} of {totalCount} variants</span>
            <div className="flex items-center gap-2">
              <Select value={pageSize} onChange={(e) => { const size = Number(e.target.value); setPageSize(size); navigate(1, search, size); }} className="w-[90px]" aria-label="Page size">
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </Select>
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => navigate(page - 1, search, pageSize)}>Previous</Button>
              <span className="text-xs">Page {page} of {Math.max(1, Math.ceil(totalCount / pageSize))}</span>
              <Button size="sm" variant="secondary" disabled={page >= Math.max(1, Math.ceil(totalCount / pageSize))} onClick={() => navigate(page + 1, search, pageSize)}>Next</Button>
            </div>
          </div>

          <Card className="mt-4">
            <CardContent className="flex flex-col gap-3 px-4 py-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <p className="text-sm font-semibold text-ink">{totalLabels > 0 ? `${totalLabels} label${totalLabels === 1 ? '' : 's'} ready for ${selectedList.length} SKU${selectedList.length === 1 ? '' : 's'}` : 'No labels selected yet'}</p>
                <p className="mt-0.5 text-xs text-neutral-500">Labels print one per page on {orientation === 'portrait' ? '25 × 50 mm portrait' : '50 × 25 mm landscape'} stock. The preview opens before printing.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1 text-xs text-neutral-500">Orientation
                  <select value={orientation} onChange={(e) => setOrientation(e.target.value as 'landscape' | 'portrait')} className="rounded border border-neutral-300 bg-white px-2 py-1 text-xs" aria-label="Label orientation">
                    <option value="landscape">50 × 25 mm landscape</option>
                    <option value="portrait">25 × 50 mm portrait</option>
                  </select>
                </label>
                <label className="flex items-center gap-1 text-xs text-neutral-500">Printer DPI
                  <select value={dpi} onChange={(e) => setDpi(Number(e.target.value) as 203 | 300)} className="rounded border border-neutral-300 bg-white px-2 py-1 text-xs" aria-label="Printer DPI">
                    <option value={203}>203</option>
                    <option value={300}>300</option>
                  </select>
                </label>
                <Button variant="secondary" loading={busy === 'pdf'} disabled={Boolean(busy) || totalLabels === 0} onClick={downloadPdf}><FileDown /> Download PDF</Button>
                <Button loading={busy === 'preview'} disabled={Boolean(busy) || totalLabels === 0} onClick={openPreview}><Printer /> Preview &amp; print labels</Button>
              </div>
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-4">
          <Card className="xl:sticky xl:top-20">
            <CardHeader>
              <CardTitle>Barcode preview</CardTitle>
              <CardDescription>{focused ? 'Select a row to preview its barcode and label.' : 'Search and select a variant.'}</CardDescription>
            </CardHeader>
            <CardContent>
              {!focused ? <EmptyState icon={BarcodeIcon} title="No variant selected" /> : (
                <>
                  <div className="mb-3 flex flex-wrap gap-1.5">
                    {FORMATS.map((f) => {
                      const disabled = f.value === 'EAN13' && !focused.gtin;
                      return (
                        <button key={f.value} type="button" disabled={disabled} title={disabled ? 'Add a valid 13-digit GTIN to this variant to use EAN-13.' : f.hint} onClick={() => setFormat(f.value)}
                          className={cn('rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors', format === f.value ? 'border-ink bg-ink text-white' : 'border-neutral-300 bg-white text-neutral-700 hover:border-neutral-500', disabled && 'cursor-not-allowed opacity-40')}>
                          {f.value === 'QRCODE' ? <QrCode className="mr-1 inline h-3.5 w-3.5" /> : null}{f.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex min-h-[150px] items-center justify-center rounded-xl border border-neutral-200 bg-neutral-50 p-4">
                    {format === 'QRCODE' && previewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={previewUrl} src={previewUrl} alt={`QR code for ${focused.sku}`} className="h-[150px] w-[150px] object-contain" onError={() => setImgError(true)} loading="lazy" decoding="async" />
                    ) : previewUrl && !imgError ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={previewUrl} src={previewUrl} alt={`${format} barcode for ${focused.sku}`} className="h-auto max-h-[130px] w-full max-w-[290px] object-contain" onError={() => setImgError(true)} loading="lazy" decoding="async" />
                    ) : (
                      <p className="px-3 text-center text-xs text-neutral-500">{imgError ? 'Could not render this barcode. Check the value for the selected format.' : 'Add a valid GTIN to preview EAN-13.'}</p>
                    )}
                  </div>
                  <p className="mt-2 text-center font-mono text-xs font-semibold text-ink">{format === 'EAN13' ? focused.gtin : focused.barcodeValue}</p>

                  <div className="mt-4 rounded-xl border border-neutral-200 p-3">
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Label preview · {orientation === 'portrait' ? '25 × 50 mm portrait' : '50 × 25 mm landscape'}</p>
                    <div className="overflow-x-auto pb-1">
                      <div className={cn('mx-auto border border-dashed border-neutral-300', orientation === 'portrait' ? 'w-[25mm]' : 'w-[50mm]')}>
                        <ProductLabel orientation={orientation} label={{ sku: focused.sku, productName: focused.productName, colour: focused.colour, size: focused.size, mrp: focused.mrp }} />
                      </div>
                    </div>
                  </div>

                  <dl className="mt-3 space-y-1 text-xs">
                    <div className="flex justify-between gap-3"><dt className="text-neutral-500">Variant</dt><dd className="text-right font-medium">{focused.productName} · {focused.colour} / {focused.size}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-neutral-500">Stock</dt><dd className="text-right font-medium">{focused.available} available ({focused.onHand} on hand)</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-neutral-500">Code 128 labels printed</dt><dd className="text-right font-medium">{focused.barcodes.find((b) => b.format === 'CODE128')?.printCount ?? 0}</dd></div>
                  </dl>

                  <div className="mt-4 grid grid-cols-3 gap-2">
                    <Button size="sm" variant="secondary" loading={busy === 'single-png'} disabled={Boolean(busy)} onClick={() => downloadSingle('png')}><Download /> PNG</Button>
                    <Button size="sm" variant="secondary" loading={busy === 'single-svg'} disabled={Boolean(busy)} onClick={() => downloadSingle('svg')}><Download /> SVG</Button>
                    <Button size="sm" variant="secondary" loading={busy === 'single-pdf'} disabled={Boolean(busy) || format !== 'CODE128'} title={format !== 'CODE128' ? 'PDF label is Code 128 only' : 'Download 50 × 25 mm PDF label'} onClick={() => downloadSingle('pdf')}><FileDown /> PDF</Button>
                  </div>
                  <Button className="mt-2 w-full" variant={selected[focused.id] ? 'outline' : 'default'} onClick={() => {
                    setSelected((prev) => { const next = { ...prev }; if (next[focused.id]) delete next[focused.id]; else next[focused.id] = { variant: focused, quantity: 1 }; return next; });
                  }}>
                    {selected[focused.id] ? 'Remove from print list' : 'Add to print list'}
                  </Button>
                  <p className="mt-2 text-[11px] leading-relaxed text-neutral-500">Barcode data identifies the variant by its SKU. Product labels are separate from 100 × 150 mm courier labels.</p>
                </>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>

      <Dialog
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Print preview · Product barcode labels"
        description={`${previewLabels.length} label${previewLabels.length === 1 ? '' : 's'} · ${orientation === 'portrait' ? '25 × 50 mm portrait' : '50 × 25 mm landscape'} · Code 128 · ${dpi} DPI · one label per page`}
        size="xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPreviewOpen(false)}>Close</Button>
            <Button onClick={async () => { const { printProductLabels } = await import('@/lib/label-print'); printProductLabels(previewLabels, undefined, orientation); toast(`Print dialog opened. Select the thermal label printer with ${orientation === 'portrait' ? '25 × 50 mm' : '50 × 25 mm'} stock and scaling at 100%.`, 'info'); }}><Printer /> Print {previewLabels.length} label{previewLabels.length === 1 ? '' : 's'}</Button>
          </>
        }
      >
        <Alert variant="info" className="mb-4" title="Before printing">
          In the browser print dialog choose the thermal printer, paper size {orientation === 'portrait' ? '25 × 50 mm' : '50 × 25 mm'}, margins None and scale 100%. Disable browser headers and footers. Labels are shown at actual size below. Load the matching label roll into the printer before printing.
        </Alert>
        <div className="max-h-[52vh] overflow-auto rounded-xl border border-neutral-200 bg-neutral-100 p-4">
          <div className="flex flex-wrap justify-center gap-3">
            {previewLabels.slice(0, 60).map((label, i) => (
              <div key={i} className="border border-neutral-300 bg-white shadow-sm"><ProductLabel orientation={orientation} label={label} /></div>
            ))}
          </div>
          {previewLabels.length > 60 ? <p className="mt-3 text-center text-xs text-neutral-500">Preview shows the first 60 of {previewLabels.length} labels. All labels will be sent to the printer.</p> : null}
        </div>
      </Dialog>
    </div>
  );
}
