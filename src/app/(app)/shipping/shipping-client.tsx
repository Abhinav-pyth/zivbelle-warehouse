'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Download, ExternalLink, FileUp, Printer, Truck, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import { FilterBar, SearchInput } from '@/components/ui/filters';
import { useToast } from '@/components/ui/toast';
import { apiFetch, apiUpload } from '@/lib/client';
import { cn, formatDate } from '@/lib/utils';
import { useSortable } from '@/lib/use-sortable';
import { useSortHeader, useFilterHeader } from '@/components/ui/table-sort';

interface ShipmentRow {
  id: string; orderId: string; courier: string; awbNumber: string; trackingStatus: string; labelFileName: string | null; labelSizeBytes: number | null;
  labelUploadedAt: string | null; labelUploadedBy: { name: string } | null; createdAt: string; updatedAt: string; hasUploadedLabel: boolean;
  order: { id: string; orderNumber: string; externalOrderId: string | null; status: string; paymentStatus: string; totalAmount: number; channel: { name: string }; customer: { name: string; city: string; state: string; pincode: string } };
}
interface OrderOpt { id: string; orderNumber: string; externalOrderId: string | null; status: string; courier: string | null; awbNumber: string | null; channel: { name: string }; customer: { name: string; city: string } }
interface Provider { key: string; name: string; isEnabled: boolean; adapterRegistered: boolean; configured: boolean }

export function ShippingClient({ initial, providers, canUpload }: { initial: { items: ShipmentRow[]; orders: OrderOpt[] }; providers: Provider[]; canUpload: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [orderId, setOrderId] = React.useState('');
  const [courier, setCourier] = React.useState('');
  const [awb, setAwb] = React.useState('');
  const [error, setError] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const [uploadFor, setUploadFor] = React.useState<ShipmentRow | null>(null);

  function chooseOrder(id: string) {
    setOrderId(id);
    const o = initial.orders.find((x) => x.id === id);
    if (o) { setCourier(o.courier ?? ''); setAwb(o.awbNumber ?? ''); }
    setError('');
  }

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault(); setError('');
    if (!orderId) { setError('Select an order.'); return; }
    if (courier.trim().length < 2) { setError('Enter the courier name.'); return; }
    if (awb.trim().length < 4) { setError('Enter the real AWB / tracking number from the courier. The application does not generate AWB numbers.'); return; }
    setSaving(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/shipments', { method: 'POST', json: { orderId, courier, awbNumber: awb } });
      toast(`${res.message} You can now upload the courier PDF or print the generated 100 × 150 mm label.`, 'success');
      setOrderId(''); setCourier(''); setAwb('');
      router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save shipment details.'); } finally { setSaving(false); }
  }

  const q = search.trim().toLowerCase();
  const [colFilters, setColFilters] = React.useState<Record<string, string>>({});
  const { sortKey, sortDir, toggle, sorted } = useSortable(initial.items, 'order.orderNumber', 'asc');
  const rows = sorted.filter((s) => !q || [s.awbNumber, s.courier, s.order.orderNumber, s.order.externalOrderId, s.order.customer.name, s.order.customer.city].some((v) => String(v ?? '').toLowerCase().includes(q))).filter((s) => {
    const get = (k: string) => (colFilters[k] ?? '').trim().toLowerCase();
    if (get('order') && !`${s.order.orderNumber} ${s.order.externalOrderId ?? ''} ${s.order.customer.name} ${s.order.customer.city}`.toLowerCase().includes(get('order'))) return false;
    if (get('courier') && !`${s.courier} ${s.awbNumber} ${s.trackingStatus}`.toLowerCase().includes(get('courier'))) return false;
    if (get('status') && !`${s.order.status} ${s.order.paymentStatus}`.toLowerCase().includes(get('status'))) return false;
    if (get('label') && !`${s.labelFileName ?? ''}`.toLowerCase().includes(get('label'))) return false;
    return true;
  });

  const readyForAwb = React.useMemo(
    () => initial.orders.filter((o) => ['PICKED', 'PACKING', 'PACKED'].includes(o.status) && !o.awbNumber),
    [initial.orders],
  );

  const SortTh = useSortHeader(sortKey, sortDir, toggle);
  const FilterTh = useFilterHeader(colFilters, setColFilters);

  return (
    <div>
      <PageHeader title="Shipping Labels" description="Courier labels are 100 × 150 mm (4 × 6 inch). They are separate from 50 × 25 mm product barcode labels." />

      <Alert variant="info" className="mb-5" title="Real courier labels only">
        The application never invents AWB or tracking numbers. Enter the AWB issued by your courier, upload the label PDF from the courier portal, or print the 100 × 150 mm label generated from the real AWB you entered. Product barcode labels are printed from Barcode Generator.
      </Alert>

      <div className="grid gap-5 xl:grid-cols-[380px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Truck className="h-4 w-4" /> Courier &amp; AWB details</CardTitle><CardDescription>Save or update shipment details for an order. No stock changes happen here; dispatch does that on the Orders page.</CardDescription></CardHeader>
            <CardContent>
              {!canUpload ? <Alert variant="info">Your role can view and print labels but cannot change shipment details.</Alert> : (
                <form onSubmit={saveDetails} className="space-y-3.5">
                  {error ? <Alert variant="error">{error}</Alert> : null}
                  <Field label="Order" htmlFor="ship-order"><Select id="ship-order" required value={orderId} onChange={(e) => chooseOrder(e.target.value)}><option value="">Select an order…</option>{initial.orders.map((o) => <option key={o.id} value={o.id}>{o.orderNumber} · {o.customer.name} · {o.channel.name} · {o.status}{o.externalOrderId ? ` · ${o.externalOrderId}` : ''}</option>)}</Select></Field>
                  {readyForAwb.length > 0 ? (
                    <div>
                      <p className="field-label">Ready for AWB ({readyForAwb.length})</p>
                      <div className="flex flex-wrap gap-1.5">
                        {readyForAwb.slice(0, 6).map((o) => (
                          <button key={o.id} type="button" onClick={() => chooseOrder(o.id)} className={cn('rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors', orderId === o.id ? 'border-ink bg-ink text-white' : 'border-neutral-300 bg-white text-neutral-700 hover:border-neutral-500')}>
                            {o.orderNumber} · {o.customer.name}
                          </button>
                        ))}
                      </div>
                      <p className="mt-1 text-[11px] text-neutral-500">Packed or picked orders without an AWB.{readyForAwb.length > 6 ? ` Showing 6 of ${readyForAwb.length}; use the Order list for others.` : ''}</p>
                    </div>
                  ) : null}
                  <Field label="Courier name" htmlFor="ship-courier"><Input id="ship-courier" required value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="Delhivery, Blue Dart, India Post…" /></Field>
                  <Field label="AWB / tracking number" htmlFor="ship-awb" hint="Copy this exactly from the courier manifest or label."><Input id="ship-awb" required value={awb} onChange={(e) => setAwb(e.target.value)} placeholder="As issued by the courier" className="font-mono" /></Field>
                  <Button type="submit" className="w-full" loading={saving}><Truck /> Save shipment details</Button>
                  <p className="text-xs leading-relaxed text-neutral-500">If you change the AWB or courier of an existing shipment, its uploaded PDF is cleared so an old label cannot be printed for a new AWB.</p>
                </form>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-sm">Shipping provider status</CardTitle><CardDescription className="text-xs">Automatic courier API integration is shown only when a real adapter and credentials exist.</CardDescription></CardHeader>
            <CardContent className="space-y-2">
              {providers.length === 0 ? <p className="text-sm text-neutral-500">No shipping provider is registered.</p> : providers.map((p) => (
                <div key={p.key} className="flex items-start justify-between gap-3 rounded-xl border border-neutral-200 p-3">
                  <div><p className="text-sm font-semibold">{p.name}</p><p className="mt-0.5 text-xs leading-relaxed text-neutral-500">{p.adapterRegistered ? (p.configured ? 'Adapter and credentials configured.' : 'Adapter installed, credentials missing.') : 'No adapter installed. Use courier PDF upload or generated 100 × 150 mm labels.'}</p></div>
                  <Badge variant={p.isEnabled ? 'success' : 'muted'}>{p.isEnabled ? 'Enabled' : 'Not enabled'}</Badge>
                </div>
              ))}
              <p className="text-xs leading-relaxed text-neutral-500">Adapter contract: <span className="font-mono">src/lib/shipping-adapter.ts</span>. Shiprocket or another provider can be added there and enabled in Users &amp; Settings once its credentials work.</p>
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0">
          <FilterBar onSubmit={(e) => e.preventDefault()}>
            <SearchInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter shipments by AWB, courier, order number or customer" aria-label="Search shipments" />
          </FilterBar>

          <div className="table-wrap">
            {rows.length === 0 ? (
              <EmptyState icon={Truck} title="No shipments found" description={initial.items.length === 0 ? 'Save courier and AWB details for an order to create a shipment record. Dispatch on the Orders page also creates one.' : 'Clear the filter to see all shipments.'} />
            ) : (
              <table className="data-table">
                <thead>
                  <tr><SortTh k="order.orderNumber" label="Order / Customer" /><SortTh k="courier" label="Courier / AWB" /><SortTh k="order.status" label="Status" /><SortTh k="labelFileName" label="Courier label PDF" /><th className="text-right">Actions</th></tr>
                  <tr><FilterTh k="order" placeholder="Order" /><FilterTh k="courier" placeholder="Courier" /><FilterTh k="status" placeholder="Status" /><FilterTh k="label" placeholder="Label" /><th></th></tr>
                </thead>
                <tbody>
                  {rows.map((s) => (
                    <tr key={s.id}>
                      <td><p className="font-mono text-xs font-bold text-ink">{s.order.orderNumber}</p><p className="mt-0.5 text-sm font-semibold">{s.order.customer.name}</p><p className="text-xs text-neutral-500">{s.order.channel.name}{s.order.externalOrderId ? ` · ${s.order.externalOrderId}` : ''} · {s.order.customer.city}, {s.order.customer.state} - {s.order.customer.pincode}</p></td>
                      <td><p className="text-sm font-semibold">{s.courier}</p><p className="font-mono text-xs text-neutral-600">{s.awbNumber}</p><p className="mt-0.5 text-[11px] text-neutral-500">Tracking: {s.trackingStatus}</p></td>
                      <td><Badge variant={statusVariant(s.order.status)}>{s.order.status}</Badge></td>
                      <td className="max-w-[220px]">{s.labelFileName ? <><p className="truncate text-xs font-semibold text-emerald-700">{s.labelFileName}</p><p className="text-[11px] text-neutral-500">{s.labelSizeBytes ? `${Math.ceil(s.labelSizeBytes / 1024)} KB · ` : ''}{s.labelUploadedAt ? formatDate(s.labelUploadedAt, true) : ''}{s.labelUploadedBy ? ` · ${s.labelUploadedBy.name}` : ''}</p></> : <span className="text-xs text-neutral-400">No PDF uploaded</span>}</td>
                      <td>
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {s.hasUploadedLabel ? (
                            <>
                              <a href={`/api/shipments/${s.id}/label`} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-2.5 text-xs font-semibold text-white hover:bg-neutral-800" title="Open uploaded courier PDF and print"><Printer className="h-3.5 w-3.5" /> Print PDF</a>
                              <a href={`/api/shipments/${s.id}/label?download=1`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-neutral-300 px-2.5 text-xs font-semibold hover:bg-neutral-100"><Download className="h-3.5 w-3.5" /> Download</a>
                            </>
                          ) : null}
                          <a href={`/api/shipments/${s.id}/generated-label`} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-neutral-300 px-2.5 text-xs font-semibold hover:bg-neutral-100" title="Generated 100 × 150 mm courier label from the saved AWB"><ExternalLink className="h-3.5 w-3.5" /> 100×150 label</a>
                          {canUpload ? <Button size="sm" variant="secondary" onClick={() => setUploadFor(s)}><Upload /> {s.hasUploadedLabel ? 'Replace PDF' : 'Upload PDF'}</Button> : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-neutral-500">Printing: open the PDF, choose the Helett H30CPro (4-inch thermal label printer), paper 100 × 150 mm / 4 × 6 in, scale 100% (Actual size) and margins None. Load the 4 × 6 labels into the printer&apos;s inbuilt paper holder first. Uploaded courier PDFs keep their original layout; generated labels are exactly 100 × 150 mm with a Code 128 barcode of the AWB.</p>
        </div>
      </div>

      {uploadFor ? <UploadLabelDialog shipment={uploadFor} onClose={() => setUploadFor(null)} onUploaded={(msg) => { toast(msg, 'success'); setUploadFor(null); router.refresh(); }} /> : null}
    </div>
  );
}

function UploadLabelDialog({ shipment, onClose, onUploaded }: { shipment: ShipmentRow; onClose: () => void; onUploaded: (message: string) => void }) {
  const [file, setFile] = React.useState<File | null>(null);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('');
    if (!file) { setError('Choose the courier label PDF first.'); return; }
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') { setError('Upload the courier label as a PDF file.'); return; }
    if (file.size > 5 * 1024 * 1024) { setError('PDF must be 5 MB or smaller.'); return; }
    setBusy(true);
    try {
      const res = await apiUpload<{ message: string }>(`/api/shipments/${shipment.id}/label`, file);
      onUploaded(res.message);
    } catch (err) { setError(err instanceof Error ? err.message : 'Upload failed.'); } finally { setBusy(false); }
  }

  return (
    <Dialog open onClose={onClose} title={`${shipment.hasUploadedLabel ? 'Replace' : 'Upload'} courier label PDF`} description={`${shipment.order.orderNumber} · ${shipment.courier} · AWB ${shipment.awbNumber}`} size="md"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="upload-label-form" loading={busy} disabled={!file}><FileUp /> Upload label PDF</Button></>}>
      <form id="upload-label-form" onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Alert variant="info">Upload the shipping label PDF downloaded from the courier or shipping platform for this exact AWB. Only PDF files up to 5 MB are accepted. The PDF is stored with the shipment and served only to signed-in users.</Alert>
        <div>
          <label htmlFor="label-pdf-file" className="field-label">Courier label PDF</label>
          <input ref={inputRef} id="label-pdf-file" type="file" accept=".pdf,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-3 py-3 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-ink file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white" />
        </div>
        <p className="text-xs text-neutral-500">Tip: courier labels are usually 100 × 150 mm (4 × 6 in). Print at actual size on the thermal printer.</p>
      </form>
    </Dialog>
  );
}
