'use client';

import * as React from 'react';
import { Download, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Alert } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiUpload } from '@/lib/client';

interface OrderImportSummary { totalRows: number; ordersCreated: number; duplicates: number; failed: number; errors: { row: number; message: string }[] }

export function OrdersImportDialog({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: () => void }) {
  const { toast } = useToast();
  const [file, setFile] = React.useState<File | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<OrderImportSummary | null>(null);
  const [error, setError] = React.useState('');
  const inputRef = React.useRef<HTMLInputElement>(null);

  async function upload(e: React.FormEvent) {
    e.preventDefault(); if (!file) { setError('Choose a CSV or XLSX file first.'); return; }
    setBusy(true); setError(''); setResult(null);
    try {
      const res = await apiUpload<OrderImportSummary>('/api/orders/import', file);
      setResult(res);
      if (res.ordersCreated > 0) { toast(`Imported ${res.ordersCreated} order(s).`, 'success'); onImported(); }
      else if (res.duplicates > 0 && res.failed === 0) toast(`All ${res.duplicates} order(s) already exist. No duplicates created.`, 'info');
    } catch (err) { setError(err instanceof Error ? err.message : 'Import failed.'); } finally { setBusy(false); }
  }

  function close() { setFile(null); setResult(null); setError(''); if (inputRef.current) inputRef.current.value = ''; onClose(); }

  return (
    <Dialog open={open} onClose={close} title="Import orders" description="Upload a marketplace or website export as CSV or Excel (.xlsx)." size="lg">
      <form onSubmit={upload} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Alert variant="info" title="File format">
          Columns: channel (WEBSITE, MEESHO, AMAZON, MYNTRA, FLIPKART, OTHER), externalOrderId, orderDate, customerName, phone, email, addressLine1, addressLine2, city, state, pincode, sku, quantity, unitPrice, paymentStatus, shippingCharges, discount, notes. One row = one order item. Rows with the same channel and externalOrderId are grouped into one order. externalOrderId is required and is used to detect duplicates. &quot;Paid&quot; or &quot;COD&quot; prepaid orders use paymentStatus PAID/COD; nothing is paid automatically.
        </Alert>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- API file download, not a page */}
        <a href="/api/orders/import/template" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink underline underline-offset-2"><Download className="h-4 w-4" /> Download CSV template</a>
        <div>
          <label htmlFor="order-import-file" className="field-label">CSV or XLSX file (max 5 MB, 2000 rows)</label>
          <input ref={inputRef} id="order-import-file" type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full rounded-lg border border-dashed border-neutral-300 bg-neutral-50 px-3 py-3 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-ink file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white" />
        </div>
        {result ? (
          <div className="rounded-xl border border-neutral-200 p-4">
            <p className="text-sm font-semibold">Import result</p>
            <p className="mt-1 text-sm text-neutral-600">{result.ordersCreated} order(s) created · {result.duplicates} duplicate order(s) skipped · {result.failed} failed · {result.totalRows} data rows read</p>
            {result.errors.length ? <div className="mt-3 max-h-44 overflow-y-auto rounded-lg border border-red-200 bg-red-50 p-2.5"><ul className="space-y-1 text-xs text-red-800">{result.errors.map((er, i) => <li key={i}>Row {er.row}: {er.message}</li>)}</ul></div> : null}
          </div>
        ) : null}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={close}>Close</Button><Button type="submit" loading={busy} disabled={!file}><Upload /> Import orders</Button></div>
      </form>
    </Dialog>
  );
}
