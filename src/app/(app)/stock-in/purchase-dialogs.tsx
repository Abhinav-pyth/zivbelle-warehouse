'use client';

import * as React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Alert } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { formatCurrency } from '@/lib/utils';
import { invalidateProductQuickView } from '@/components/product-quick-view';
import { CostBreakdownFields, costBreakdownStrings, type CostBreakdownStrings } from '@/components/cost-breakdown-fields';
import { COST_COMPONENTS, costBreakdownTotal } from '@/lib/cost-breakdown';

interface SupplierOpt { id: string; name: string; gstin?: string | null }
interface VariantOpt { id: string; productId: string; sku: string; costPrice: number; label: string }
export interface EditablePurchase {
  id: string;
  purchaseNumber: string;
  supplier: string;
  invoiceNumber: string | null;
  purchaseDate: string;
  notes: string | null;
  transportCost: number;
  transferCost: number;
  boxCost: number;
  polytheneCost: number;
  paperCost: number;
  barcodePrinterCost: number;
  barcodeReaderCost: number;
  barcodePaperCost: number;
  otherCost: number;
  items: { variantId: string; sku: string; productId: string; quantity: number; unitCost: number }[];
}

interface EditLine { key: number; sku: string; quantity: string; unitCost: string }

let editLineKey = 0;
const newEditLine = (): EditLine => ({ key: ++editLineKey, sku: '', quantity: '1', unitCost: '' });

export function EditPurchaseDialog({ purchase, suppliers, variants, onClose, onSaved }: {
  purchase: EditablePurchase;
  suppliers: SupplierOpt[];
  variants: VariantOpt[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const variantBySku = React.useMemo(() => new Map(variants.map((v) => [v.sku, v])), [variants]);
  const [supplierId, setSupplierId] = React.useState(() => suppliers.find((s) => s.name === purchase.supplier)?.id ?? '');
  const [invoiceNumber, setInvoiceNumber] = React.useState(purchase.invoiceNumber ?? '');
  const [purchaseDate, setPurchaseDate] = React.useState(() => purchase.purchaseDate.slice(0, 10));
  const [notes, setNotes] = React.useState(purchase.notes ?? '');
  const [lines, setLines] = React.useState<EditLine[]>(() => purchase.items.map((i) => ({
    key: ++editLineKey, sku: i.sku, quantity: String(i.quantity), unitCost: String(i.unitCost),
  })));
  const [breakdown, setBreakdown] = React.useState<CostBreakdownStrings>(() => costBreakdownStrings(
    Object.fromEntries(COST_COMPONENTS.map(({ key }) => [key, purchase[key]])),
  ));
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  function updateLine(key: number, patch: Partial<EditLine>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  const totalUnits = lines.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
  const totalValue = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitCost) || 0), 0);
  const extraCost = costBreakdownTotal(breakdown);
  const landedValue = Math.round((totalValue + extraCost + Number.EPSILON) * 100) / 100;

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('');
    if (!supplierId) { setError('Select a supplier.'); return; }
    if (lines.length === 0) { setError('Add at least one item with SKU, quantity and unit cost.'); return; }
    const items: { sku: string; quantity: number; unitCost: number }[] = [];
    for (const [i, l] of lines.entries()) {
      const sku = l.sku.trim().toUpperCase();
      const quantity = Number(l.quantity);
      const unitCost = Number(l.unitCost);
      if (!sku) { setError(`Line ${i + 1}: select or type a SKU.`); return; }
      if (!Number.isInteger(quantity) || quantity < 1) { setError(`Line ${i + 1}: quantity must be a whole number of at least 1.`); return; }
      if (!Number.isFinite(unitCost) || unitCost < 0) { setError(`Line ${i + 1}: enter a valid unit cost.`); return; }
      items.push({ sku, quantity, unitCost });
    }
    const breakdownCosts = Object.fromEntries(COST_COMPONENTS.map(({ key }) => [key, Number(breakdown[key] || 0)]));
    if (!Object.values(breakdownCosts).every((n) => Number.isFinite(n) && n >= 0)) { setError('Enter valid non-negative numbers for the cost breakdown.'); return; }
    setBusy(true);
    try {
      const res = await apiFetch<{ purchase: { purchaseNumber: string }; message: string }>(`/api/purchases/${purchase.id}`, {
        method: 'PATCH',
        json: { supplierId, invoiceNumber: invoiceNumber || null, purchaseDate: purchaseDate || null, notes: notes || null, items, ...breakdownCosts },
      });
      toast(res.message, 'success');
      const touched = new Set<string>();
      for (const old of purchase.items) touched.add(old.sku);
      for (const it of items) touched.add(it.sku);
      for (const sku of touched) {
        const v = variantBySku.get(sku);
        if (v) invalidateProductQuickView(v.productId, v.id);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update purchase.');
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onClose={onClose} title={`Edit ${purchase.purchaseNumber}`} description="Stock balances, variant actual costs, and linked Accounts expenses update together." size="lg">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Supplier" htmlFor="edit-pur-supplier" className="sm:col-span-2">
            <Select id="edit-pur-supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">Select supplier…</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="Supplier invoice number (optional)" htmlFor="edit-pur-invoice"><Input id="edit-pur-invoice" value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} /></Field>
          <Field label="Purchase date" htmlFor="edit-pur-date"><Input id="edit-pur-date" type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} /></Field>
          <Field label="Notes (optional)" htmlFor="edit-pur-notes" className="sm:col-span-2"><Textarea id="edit-pur-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="field-label mb-0">Items</p>
            <Button type="button" size="sm" variant="secondary" onClick={() => setLines((p) => [...p, newEditLine()])}><Plus /> Add line</Button>
          </div>
          <datalist id="edit-purchase-sku-options">{variants.map((v) => <option key={v.id} value={v.sku}>{v.label}</option>)}</datalist>
          <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
            {lines.map((l, idx) => {
              const known = variantBySku.get(l.sku.trim().toUpperCase());
              return (
                <div key={l.key} className="rounded-xl border border-neutral-200 bg-neutral-50/50 p-3">
                  <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_80px_110px_36px] sm:items-end">
                    <Field label={`SKU (line ${idx + 1})`} htmlFor={`edit-pur-sku-${l.key}`}><Input id={`edit-pur-sku-${l.key}`} list="edit-purchase-sku-options" value={l.sku} onChange={(e) => updateLine(l.key, { sku: e.target.value.toUpperCase() })} className="font-mono text-xs font-semibold" autoComplete="off" /></Field>
                    <Field label="Quantity" htmlFor={`edit-pur-qty-${l.key}`}><Input id={`edit-pur-qty-${l.key}`} type="number" min={1} step={1} value={l.quantity} onChange={(e) => updateLine(l.key, { quantity: e.target.value })} /></Field>
                    <Field label="Unit cost ₹" htmlFor={`edit-pur-cost-${l.key}`}><Input id={`edit-pur-cost-${l.key}`} type="number" min={0} step="0.01" value={l.unitCost} onChange={(e) => updateLine(l.key, { unitCost: e.target.value })} /></Field>
                    <Button type="button" size="icon" variant="ghost" onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))} aria-label="Remove line"><Trash2 className="text-red-600" /></Button>
                  </div>
                  <p className="mt-1.5 text-xs text-neutral-500">{l.sku.trim() ? (known ? known.label : 'SKU not found in active variants.') : 'Choose a SKU.'}</p>
                </div>
              );
            })}
          </div>
          {lines.length === 0 ? <p className="text-xs text-red-600">A purchase needs at least one item. Add a line, or cancel the purchase instead.</p> : null}
        </div>

        <CostBreakdownFields
          idPrefix="edit-pur-cost"
          values={breakdown}
          onChange={(key, value) => setBreakdown((b) => ({ ...b, [key]: value }))}
          baseCost={totalValue}
          units={totalUnits}
          summaryLabel="Landed value"
        />

        <div className="flex flex-col gap-2 rounded-xl bg-neutral-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-neutral-600"><strong className="text-ink">{totalUnits}</strong> unit(s) · goods {formatCurrency(totalValue)} · extra {formatCurrency(extraCost)} · landed <strong className="text-ink">{formatCurrency(landedValue)}</strong></p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>Close</Button>
            <Button type="submit" loading={busy} disabled={lines.length === 0}>Save changes</Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}

export function CancelPurchaseDialog({ purchase, onClose, onSaved }: {
  purchase: { id: string; purchaseNumber: string; supplier: string; items: { variantId: string; sku: string; productId: string }[] };
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [reason, setReason] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('');
    if (reason.trim().length < 3) { setError('Enter a reason to cancel the purchase.'); return; }
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>(`/api/purchases/${purchase.id}/cancel`, { method: 'POST', json: { reason: reason.trim() } });
      toast(res.message, 'success');
      for (const item of purchase.items) invalidateProductQuickView(item.productId, item.variantId);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not cancel purchase.');
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onClose={onClose} title={`Cancel ${purchase.purchaseNumber}`} description={`${purchase.supplier} · this cannot be undone.`} size="md">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Alert variant="warning" title="What cancellation does">
          It takes the received stock back out of inventory with a ledger entry. It marks the purchase cancelled and keeps the record for history. It deletes the automatic extra cost expenses and the linked STOCK expense of this purchase from Accounts. Stock that was already sold or used must be corrected first.
        </Alert>
        <Field label="Reason" htmlFor="cancel-pur-reason" hint="Shown on the purchase record and in the audit log.">
          <Textarea id="cancel-pur-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Wrong entry, duplicate purchase, wrong supplier…" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Keep purchase</Button>
          <Button type="submit" variant="destructive" loading={busy}>Cancel purchase</Button>
        </div>
      </form>
    </Dialog>
  );
}
