'use client';

import * as React from 'react';
import Link from 'next/link';
import { Download, Eye, FileDown, Package, Printer, QrCode, Search, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState, PageHeader } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/form';
import { navTabClass } from '@/components/ui/section-nav';
import { useToast } from '@/components/ui/toast';
import { apiFetch, downloadFrom } from '@/lib/client';

interface QrAsset {
  id: string;
  title: string;
  type: string;
  category: string | null;
  isActive: boolean;
  isShared?: boolean;
  approvalStatus?: string;
  createdAt: string;
}

interface BarcodeAsset {
  id: string;
  format: string;
  value: string;
  sku: string;
  productName: string;
  designCode: string;
  categoryName: string;
  colour: string;
  size: string;
  printCount: number;
  lastPrintedAt: string | null;
  generatedAt: string;
  previewUrl: string;
  svgUrl: string;
  pdfUrl: string | null;
  variantId: string;
}

interface QrResponse {
  total: number;
  active: number;
  page: number;
  pageSize: number;
  items: QrAsset[];
  categories: string[];
}

interface BarcodeResponse {
  total: number;
  page: number;
  pageSize: number;
  items: BarcodeAsset[];
  categories: string[];
}

export function AssetsClient({
  initialQrCount,
  initialActiveQrCount,
  initialBarcodeCount,
  initialQrCategories,
  initialBarcodeCategories,
}: {
  initialQrCount: number;
  initialActiveQrCount: number;
  initialBarcodeCount: number;
  initialQrCategories: string[];
  initialBarcodeCategories: string[];
}) {
  const { toast } = useToast();
  const [tab, setTab] = React.useState<'qr' | 'barcode'>('qr');

  const [qrItems, setQrItems] = React.useState<QrAsset[]>([]);
  const [qrTotal, setQrTotal] = React.useState(initialQrCount);
  const [qrActive, setQrActive] = React.useState(initialActiveQrCount);
  const [qrPage, setQrPage] = React.useState(1);
  const [qrPageSize] = React.useState(12);
  const [qrLoading, setQrLoading] = React.useState(true);
  const [qrSearch, setQrSearch] = React.useState('');
  const [qrType, setQrType] = React.useState('all');
  const [qrStatus, setQrStatus] = React.useState('all');
  const [qrCategory, setQrCategory] = React.useState('all');
  const [qrCategories, setQrCategories] = React.useState(initialQrCategories);
  const [selectedQr, setSelectedQr] = React.useState<Record<string, boolean>>({});

  const [barcodeItems, setBarcodeItems] = React.useState<BarcodeAsset[]>([]);
  const [barcodeTotal, setBarcodeTotal] = React.useState(initialBarcodeCount);
  const [barcodePage, setBarcodePage] = React.useState(1);
  const [barcodePageSize] = React.useState(12);
  const [barcodeLoading, setBarcodeLoading] = React.useState(true);
  const [barcodeSearch, setBarcodeSearch] = React.useState('');
  const [barcodeCategory, setBarcodeCategory] = React.useState('all');
  const [barcodeFormat, setBarcodeFormat] = React.useState('all');
  const [barcodeCategories, setBarcodeCategories] = React.useState(initialBarcodeCategories);
  const [selectedBarcode, setSelectedBarcode] = React.useState<Record<string, boolean>>({});

  const [preview, setPreview] = React.useState<{ kind: 'qr' | 'barcode'; item: QrAsset | BarcodeAsset } | null>(null);

  const loadQr = React.useCallback(async (nextPage = qrPage) => {
    setQrLoading(true);
    try {
      const params = new URLSearchParams({ page: String(nextPage), pageSize: String(qrPageSize) });
      if (qrSearch.trim()) params.set('search', qrSearch.trim());
      if (qrType !== 'all') params.set('type', qrType);
      if (qrStatus !== 'all') params.set('status', qrStatus);
      if (qrCategory !== 'all') params.set('category', qrCategory);
      const data = await apiFetch<QrResponse>(`/api/qr-codes?${params.toString()}`);
      setQrItems(data.items);
      setQrTotal(data.total);
      setQrActive(data.active);
      setQrPage(data.page);
      if (data.categories) setQrCategories(data.categories);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not load QR assets.', 'error');
    } finally {
      setQrLoading(false);
    }
  }, [qrPage, qrPageSize, qrSearch, qrType, qrStatus, qrCategory, toast]);

  const loadBarcodes = React.useCallback(async (nextPage = barcodePage) => {
    setBarcodeLoading(true);
    try {
      const params = new URLSearchParams({ page: String(nextPage), pageSize: String(barcodePageSize) });
      if (barcodeSearch.trim()) params.set('search', barcodeSearch.trim());
      if (barcodeCategory !== 'all') params.set('category', barcodeCategory);
      if (barcodeFormat !== 'all') params.set('format', barcodeFormat);
      const data = await apiFetch<BarcodeResponse>(`/api/assets/barcodes?${params.toString()}`);
      setBarcodeItems(data.items);
      setBarcodeTotal(data.total);
      setBarcodePage(data.page);
      if (data.categories) setBarcodeCategories(data.categories);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not load barcode assets.', 'error');
    } finally {
      setBarcodeLoading(false);
    }
  }, [barcodePage, barcodePageSize, barcodeSearch, barcodeCategory, barcodeFormat, toast]);

  React.useEffect(() => {
    void loadQr(1);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => {
    void loadBarcodes(1);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function archiveQr(id: string) {
    const target = qrItems.find((q) => q.id === id);
    // Optimistic update: mark as archived immediately.
    setQrItems((prev) => prev.map((q) => q.id === id ? { ...q, isActive: false } : q));
    try {
      await apiFetch(`/api/qr-codes/${id}`, { method: 'DELETE' });
      toast('QR code archived.', 'success');
      void loadQr(qrPage);
    } catch (error) {
      // Revert on failure.
      if (target) setQrItems((prev) => prev.map((q) => q.id === id ? { ...q, isActive: target.isActive } : q));
      toast(error instanceof Error ? error.message : 'Could not archive QR code.', 'error');
    }
  }

  async function restoreQr(id: string) {
    const target = qrItems.find((q) => q.id === id);
    // Optimistic update: mark as active immediately.
    setQrItems((prev) => prev.map((q) => q.id === id ? { ...q, isActive: true } : q));
    try {
      await apiFetch(`/api/qr-codes/${id}`, { method: 'PATCH', json: { isActive: true } });
      toast('QR code restored.', 'success');
      void loadQr(qrPage);
    } catch (error) {
      // Revert on failure.
      if (target) setQrItems((prev) => prev.map((q) => q.id === id ? { ...q, isActive: target.isActive } : q));
      toast(error instanceof Error ? error.message : 'Could not restore QR code.', 'error');
    }
  }

  async function duplicateQr(id: string) {
    try {
      await apiFetch(`/api/qr-codes/${id}/duplicate`, { method: 'POST' });
      toast('QR code duplicated.', 'success');
      void loadQr(1);
      setQrPage(1);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not duplicate QR code.', 'error');
    }
  }

  async function printSelectedQr() {
    const ids = Object.keys(selectedQr).filter((key) => selectedQr[key]);
    if (ids.length === 0) {
      toast('Select at least one QR code.', 'warning');
      return;
    }
    try {
      await downloadFrom('/api/qr-codes/sheet', { method: 'POST', json: { ids } }, 'zivbelle-qr-sheet.pdf');
      toast('Downloaded QR sheet.', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Print failed.', 'error');
    }
  }

  async function printSelectedBarcodes() {
    const ids = Object.keys(selectedBarcode).filter((key) => selectedBarcode[key]);
    const items = barcodeItems.filter((item) => ids.includes(item.id)).map((item) => ({ variantId: item.variantId, quantity: 1 }));
    if (items.length === 0) {
      toast('Select at least one barcode.', 'warning');
      return;
    }
    try {
      await downloadFrom('/api/barcodes/pdf', { method: 'POST', json: { items } }, 'zivbelle-product-labels-50x25mm.pdf');
      toast('Downloaded barcode labels.', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Print failed.', 'error');
    }
  }

  const qrEmpty = !qrLoading && qrItems.length === 0;
  const barcodeEmpty = !barcodeLoading && barcodeItems.length === 0;

  return (
    <div>
      <PageHeader
        title="Asset Library"
        description="Saved QR codes and barcode labels that are ready to preview, download and print."
        actions={
          <>
            <Link href="/qr-codes"><Button variant="secondary" size="sm">New QR code</Button></Link>
            <Link href="/barcodes"><Button variant="secondary" size="sm">Barcode labels</Button></Link>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card><CardContent className="px-4 py-3.5"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">QR codes</p><p className="mt-1 text-2xl font-bold tabular-nums text-ink">{qrTotal}</p></CardContent></Card>
        <Card><CardContent className="px-4 py-3.5"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Active QR codes</p><p className="mt-1 text-2xl font-bold tabular-nums text-ink">{qrActive}</p></CardContent></Card>
        <Card><CardContent className="px-4 py-3.5"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Barcodes</p><p className="mt-1 text-2xl font-bold tabular-nums text-ink">{barcodeTotal}</p></CardContent></Card>
        <Card><CardContent className="px-4 py-3.5"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Categories</p><p className="mt-1 text-2xl font-bold tabular-nums text-ink">{new Set([...qrCategories, ...barcodeCategories]).size}</p></CardContent></Card>
      </div>

      <div className="mb-5 flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Asset types">
        <button type="button" role="tab" aria-selected={tab === 'qr'} className={navTabClass(tab === 'qr')} onClick={() => setTab('qr')}>QR codes</button>
        <button type="button" role="tab" aria-selected={tab === 'barcode'} className={navTabClass(tab === 'barcode')} onClick={() => setTab('barcode')}>Barcodes</button>
      </div>

      {tab === 'qr' ? (
        <>
          <Card className="mb-4">
            <CardContent className="px-4 py-3.5">
              <div className="flex flex-col gap-2 lg:flex-row lg:items-end">
                <div className="relative min-w-[220px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
                  <Input aria-label="Search QR assets" className="pl-9" value={qrSearch} onChange={(event) => setQrSearch(event.target.value)} placeholder="Search title, category or payload" />
                </div>
                <Select aria-label="Filter QR by type" value={qrType} onChange={(event) => setQrType(event.target.value)}>
                  <option value="all">All types</option>
                  <option value="INSTAGRAM">Instagram</option>
                  <option value="FACEBOOK">Facebook</option>
                  <option value="YOUTUBE">YouTube</option>
                  <option value="WHATSAPP">WhatsApp</option>
                  <option value="WEBSITE">Website</option>
                  <option value="GOOGLE_MAPS">Google Maps</option>
                  <option value="VCARD">Contact card</option>
                  <option value="CUSTOM">Custom URL</option>
                </Select>
                <Select aria-label="Filter QR by status" value={qrStatus} onChange={(event) => setQrStatus(event.target.value)}>
                  <option value="all">All status</option>
                  <option value="active">Active</option>
                  <option value="archived">Archived</option>
                </Select>
                <Select aria-label="Filter QR by category" value={qrCategory} onChange={(event) => setQrCategory(event.target.value)}>
                  <option value="all">All categories</option>
                  {qrCategories.map((category) => <option key={category} value={category}>{category}</option>)}
                </Select>
                <Button size="sm" onClick={() => { setQrPage(1); void loadQr(1); }}>Go</Button>
              </div>
            </CardContent>
          </Card>

          {Object.values(selectedQr).some(Boolean) ? (
            <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-neutral-200 bg-white px-4 py-3">
              <span className="text-sm font-medium text-neutral-700">{Object.values(selectedQr).filter(Boolean).length} selected</span>
              <Button size="sm" onClick={() => void printSelectedQr()}><Printer /> Print selected sheet</Button>
              <Button size="sm" variant="ghost" onClick={() => setSelectedQr({})}>Clear</Button>
            </div>
          ) : null}

          {qrLoading ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" role="status" aria-live="polite" aria-label="Loading QR assets">
              {[0, 1, 2, 3, 4, 5].map((key) => <div key={key} className="h-72 animate-pulse rounded-2xl border border-neutral-200 bg-neutral-50" />)}
            </div>
          ) : qrEmpty ? (
            <EmptyState icon={QrCode} title="No QR assets found" description="Create a QR code in QR Code Studio, or change the filters." action={<Link href="/qr-codes"><Button size="sm" variant="secondary">New QR code</Button></Link>} />
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {qrItems.map((item) => (
                  <Card key={item.id} className="overflow-hidden">
                    <CardContent className="p-4">
                      <div className="flex items-start justify-between gap-2">
                        <label className="flex items-center gap-2 text-xs font-medium text-neutral-600">
                          <input type="checkbox" checked={Boolean(selectedQr[item.id])} onChange={(event) => setSelectedQr((current) => ({ ...current, [item.id]: event.target.checked }))} aria-label={`Select ${item.title}`} />
                          Select
                        </label>
                        <div className="flex flex-wrap justify-end gap-1">
                          <Badge variant={item.isActive ? 'success' : 'muted'}>{item.isActive ? 'Active' : 'Archived'}</Badge>
                          {item.isShared ? <Badge variant="neutral">Shared</Badge> : null}
                          {item.approvalStatus && item.approvalStatus !== 'APPROVED' ? <Badge variant="warning">{item.approvalStatus}</Badge> : null}
                        </div>
                      </div>

                      <button type="button" className="mt-3 block w-full rounded-xl border border-neutral-200 bg-white p-2 text-left" onClick={() => setPreview({ kind: 'qr', item })} aria-label={`Preview ${item.title}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={`/api/qr-codes/${item.id}/download?format=png`} alt={`${item.title} QR code`} className="mx-auto h-40 w-40 object-contain" loading="lazy" />
                      </button>

                      <div className="mt-3">
                        <p className="truncate font-semibold text-ink">{item.title}</p>
                        <p className="text-xs text-neutral-500">{item.type.replace(/_/g, ' ')}{item.category ? ` · ${item.category}` : ''}</p>
                        <p className="mt-1 text-xs text-neutral-500">Created {new Date(item.createdAt).toLocaleDateString()}</p>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-1.5">
                        <Button size="sm" variant="secondary" onClick={() => void downloadFrom(`/api/qr-codes/${item.id}/download?format=png`, {}, `${item.title}.png`)}><Download /> PNG</Button>
                        <Button size="sm" variant="secondary" onClick={() => void downloadFrom(`/api/qr-codes/${item.id}/download?format=svg`, {}, `${item.title}.svg`)}><Download /> SVG</Button>
                        <Button size="sm" variant="secondary" onClick={() => void downloadFrom(`/api/qr-codes/${item.id}/download?format=pdf`, {}, `${item.title}.pdf`)}><FileDown /> PDF</Button>
                        <Button size="sm" variant="secondary" onClick={() => void duplicateQr(item.id)}>Duplicate</Button>
                        {item.isActive ? (
                          <Button size="sm" variant="ghost" aria-label={`Archive ${item.title}`} onClick={() => void archiveQr(item.id)}><Trash2 /></Button>
                        ) : (
                          <Button size="sm" variant="secondary" onClick={() => void restoreQr(item.id)}>Restore</Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              <div className="mt-4 flex items-center justify-between text-xs text-neutral-500">
                <span>Page {qrPage} of {Math.max(1, Math.ceil(qrTotal / qrPageSize))}</span>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" disabled={qrPage <= 1} onClick={() => { const next = Math.max(1, qrPage - 1); setQrPage(next); void loadQr(next); }}>Prev</Button>
                  <Button size="sm" variant="secondary" disabled={qrPage >= Math.max(1, Math.ceil(qrTotal / qrPageSize))} onClick={() => { const next = qrPage + 1; setQrPage(next); void loadQr(next); }}>Next</Button>
                </div>
              </div>
            </>
          )}
        </>
      ) : (
        <>
          <Card className="mb-4">
            <CardContent className="px-4 py-3.5">
              <div className="flex flex-col gap-2 lg:flex-row lg:items-end">
                <div className="relative min-w-[220px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
                  <Input aria-label="Search barcode assets" className="pl-9" value={barcodeSearch} onChange={(event) => setBarcodeSearch(event.target.value)} placeholder="Search SKU, product or barcode value" />
                </div>
                <Select aria-label="Filter barcodes by category" value={barcodeCategory} onChange={(event) => setBarcodeCategory(event.target.value)}>
                  <option value="all">All categories</option>
                  {barcodeCategories.map((category) => <option key={category} value={category}>{category}</option>)}
                </Select>
                <Select aria-label="Filter barcodes by format" value={barcodeFormat} onChange={(event) => setBarcodeFormat(event.target.value)}>
                  <option value="all">All formats</option>
                  <option value="CODE128">Code 128</option>
                  <option value="EAN13">EAN-13</option>
                  <option value="QRCODE">QR code</option>
                </Select>
                <Button size="sm" onClick={() => { setBarcodePage(1); void loadBarcodes(1); }}>Go</Button>
              </div>
            </CardContent>
          </Card>

          {Object.values(selectedBarcode).some(Boolean) ? (
            <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-neutral-200 bg-white px-4 py-3">
              <span className="text-sm font-medium text-neutral-700">{Object.values(selectedBarcode).filter(Boolean).length} selected</span>
              <Button size="sm" onClick={() => void printSelectedBarcodes()}><Printer /> Print selected labels</Button>
              <Button size="sm" variant="ghost" onClick={() => setSelectedBarcode({})}>Clear</Button>
            </div>
          ) : null}

          {barcodeLoading ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" role="status" aria-live="polite" aria-label="Loading barcode assets">
              {[0, 1, 2, 3, 4, 5].map((key) => <div key={key} className="h-72 animate-pulse rounded-2xl border border-neutral-200 bg-neutral-50" />)}
            </div>
          ) : barcodeEmpty ? (
            <EmptyState icon={Package} title="No barcode assets found" description="Generate barcode labels from the Barcode Generator, or change the filters." action={<Link href="/barcodes"><Button size="sm" variant="secondary">Barcode labels</Button></Link>} />
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {barcodeItems.map((item) => (
                  <Card key={item.id} className="overflow-hidden">
                    <CardContent className="p-4">
                      <div className="flex items-start justify-between gap-2">
                        <label className="flex items-center gap-2 text-xs font-medium text-neutral-600">
                          <input type="checkbox" checked={Boolean(selectedBarcode[item.id])} onChange={(event) => setSelectedBarcode((current) => ({ ...current, [item.id]: event.target.checked }))} aria-label={`Select ${item.sku}`} />
                          Select
                        </label>
                        <Badge variant="neutral">{item.format}</Badge>
                      </div>

                      <button type="button" className="mt-3 block w-full rounded-xl border border-neutral-200 bg-white p-2 text-left" onClick={() => setPreview({ kind: 'barcode', item })} aria-label={`Preview ${item.sku}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={item.previewUrl} alt={`${item.sku} barcode`} className="mx-auto h-28 w-full object-contain" loading="lazy" />
                      </button>

                      <div className="mt-3">
                        <p className="truncate font-semibold text-ink">{item.sku}</p>
                        <p className="text-xs text-neutral-500">{item.productName}</p>
                        <p className="text-xs text-neutral-500">{item.categoryName} · {item.colour} · {item.size}</p>
                        <p className="mt-1 text-xs text-neutral-500">Printed {item.printCount} time{item.printCount === 1 ? '' : 's'}</p>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-1.5">
                        <Button size="sm" variant="secondary" onClick={() => void downloadFrom(item.previewUrl + '&download=1', {}, `${item.sku}.png`)}><Download /> PNG</Button>
                        <Button size="sm" variant="secondary" onClick={() => void downloadFrom(item.svgUrl + (item.svgUrl.includes('?') ? '&download=1' : '?download=1'), {}, `${item.sku}.svg`)}><Download /> SVG</Button>
                        {item.pdfUrl ? (
                          <Button size="sm" variant="secondary" onClick={() => void downloadFrom(item.pdfUrl as string, {}, `${item.sku}.pdf`)}><FileDown /> PDF</Button>
                        ) : null}
                        <Button size="sm" variant="secondary" onClick={() => setPreview({ kind: 'barcode', item })}><Eye /> Preview</Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              <div className="mt-4 flex items-center justify-between text-xs text-neutral-500">
                <span>Page {barcodePage} of {Math.max(1, Math.ceil(barcodeTotal / barcodePageSize))}</span>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" disabled={barcodePage <= 1} onClick={() => { const next = Math.max(1, barcodePage - 1); setBarcodePage(next); void loadBarcodes(next); }}>Prev</Button>
                  <Button size="sm" variant="secondary" disabled={barcodePage >= Math.max(1, Math.ceil(barcodeTotal / barcodePageSize))} onClick={() => { const next = barcodePage + 1; setBarcodePage(next); void loadBarcodes(next); }}>Next</Button>
                </div>
              </div>
            </>
          )}
        </>
      )}

      <Dialog open={Boolean(preview)} onClose={() => setPreview(null)} title={preview?.kind === 'qr' ? 'QR code preview' : 'Barcode preview'} description={preview?.kind === 'qr' ? (preview.item as QrAsset).title : (preview?.item as BarcodeAsset | null)?.sku}>
        {preview?.kind === 'qr' ? (
          <div className="space-y-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/qr-codes/${(preview.item as QrAsset).id}/download?format=png`} alt={(preview.item as QrAsset).title} className="mx-auto h-72 w-72 object-contain" loading="lazy" decoding="async" />
            <p className="text-sm text-neutral-600">{(preview.item as QrAsset).type.replace(/_/g, ' ')}{(preview.item as QrAsset).category ? ` · ${(preview.item as QrAsset).category}` : ''}</p>
          </div>
        ) : preview?.item ? (
          <div className="space-y-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={(preview.item as BarcodeAsset).previewUrl} alt={(preview.item as BarcodeAsset).sku} className="mx-auto h-40 w-full object-contain" loading="lazy" decoding="async" />
            <p className="text-sm text-neutral-600">{(preview.item as BarcodeAsset).productName} · {(preview.item as BarcodeAsset).colour} · {(preview.item as BarcodeAsset).size}</p>
            <p className="text-xs text-neutral-500">Value: {(preview.item as BarcodeAsset).value}</p>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}