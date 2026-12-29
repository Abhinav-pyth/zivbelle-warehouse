'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Trash2, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { invalidateProductQuickView } from '@/components/product-quick-view';
import { formatCurrency, formatDate } from '@/lib/utils';
import { ProductQuickView } from '@/components/product-quick-view';
import { CostBreakdownFields, costBreakdownStrings, type CostBreakdownStrings } from '@/components/cost-breakdown-fields';
import { COST_COMPONENTS, costBreakdownTotal } from '@/lib/cost-breakdown';
import { EditPurchaseDialog, CancelPurchaseDialog } from './purchase-dialogs';

interface SupplierOpt { id: string; name: string; gstin?: string | null }
interface VariantOpt { id: string; productId: string; sku: string; costPrice: number; label: string }
interface PurchaseRow { id: string; purchaseNumber: string; invoiceNumber: string | null; purchaseDate: string; notes: string | null; totalAmount: number; supplier: string; createdBy: string; createdAt: string; transportCost: number; transferCost: number; boxCost: number; polytheneCost: number; paperCost: number; barcodePrinterCost: number; barcodeReaderCost: number; barcodePaperCost: number; otherCost: number; items: { id: string; variantId: string; productId: string; sku: string; quantity: number; unitCost: number; landedUnitCost: number | null; productName: string }[] }
interface Line { key: number; sku: string; quantity: string; unitCost: string }

let lineKey = 0;
const newLine = (): Line => ({ key: ++lineKey, sku: '', quantity: '1', unitCost: '' });

export function PurchaseClient({ suppliers, variants, recent, canRecordExpense, canAdjust = false, bankAccounts = [], initialSku = '' }: { suppliers: SupplierOpt[]; variants: VariantOpt[]; recent: { rows: PurchaseRow[]; today: string }; canRecordExpense?: boolean; canAdjust?: boolean; bankAccounts?: { id: string; label: string }[]; initialSku?: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [supplierId, setSupplierId] = React.useState('');
  const [invoiceNumber, setInvoiceNumber] = React.useState('');
  const [purchaseDate, setPurchaseDate] = React.useState(recent.today);
  const [notes, setNotes] = React.useState('');
  const [lines, setLines] = React.useState<Line[]>(() => {
    if (!initialSku) return [newLine()];
    const match = variants.find((v) => v.sku.toUpperCase() === initialSku.toUpperCase());
    return [{ key: ++lineKey, sku: initialSku, quantity: '1', unitCost: match ? String(match.costPrice) : '' }];
  });
  const [breakdown, setBreakdown] = React.useState<CostBreakdownStrings>(() => costBreakdownStrings());
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [lastResult, setLastResult] = React.useState<{ purchaseNumber: string; units: number; total: number; extra: number; expenseRecorded: boolean } | null>(null);
  const [recordExpense, setRecordExpense] = React.useState(false);
  const [paidBy, setPaidBy] = React.useState('');
  const [bankAccountId, setBankAccountId] = React.useState((bankAccounts.find((b) => /hdfc/i.test(b.label)) ?? bankAccounts[0])?.id ?? '');
  const [expenseTxnId, setExpenseTxnId] = React.useState('');
  const [editPurchase, setEditPurchase] = React.useState<PurchaseRow | null>(null);
  const [cancelPurchase, setCancelPurchase] = React.useState<PurchaseRow | null>(null);

  const variantBySku = React.useMemo(() => new Map(variants.map((v) => [v.sku, v])), [variants]);

  function updateLine(key: number, patch: Partial<Line>) {
    setLines((prev) => prev.map((l) => {
      if (l.key !== key) return l;
      const next = { ...l, ...patch };
      if (patch.sku !== undefined) {
        const v = variantBySku.get(patch.sku.trim().toUpperCase());
        if (v && (l.unitCost === '' || l.unitCost === '0')) next.unitCost = String(v.costPrice);
      }
      return next;
    }));
  }

  const totalUnits = lines.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
  const totalValue = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitCost) || 0), 0);
  const extraCost = costBreakdownTotal(breakdown);
  const landedValue = Math.round((totalValue + extraCost + Number.EPSILON) * 100) / 100;

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setLastResult(null);
    if (!supplierId) { setError('Select a supplier.'); return; }
    const items = lines.filter((l) => l.sku.trim() || Number(l.quantity) !== 1 || l.unitCost !== '').map((l) => ({ sku: l.sku.trim().toUpperCase(), quantity: Number(l.quantity), unitCost: Number(l.unitCost) }));
    if (items.length === 0) { setError('Add at least one item with SKU, quantity and unit cost.'); return; }
    for (const [i, it] of items.entries()) {
      if (!it.sku) { setError(`Line ${i + 1}: select or type a SKU.`); return; }
      if (!Number.isInteger(it.quantity) || it.quantity < 1) { setError(`Line ${i + 1}: quantity must be a whole number of at least 1.`); return; }
      if (!Number.isFinite(it.unitCost) || it.unitCost < 0) { setError(`Line ${i + 1}: enter a valid unit cost.`); return; }
    }
    const breakdownCosts = Object.fromEntries(COST_COMPONENTS.map(({ key }) => [key, Number(breakdown[key] || 0)]));
    if (!Object.values(breakdownCosts).every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)) { setError('Enter valid non-negative numbers for the cost breakdown.'); return; }
    setBusy(true);
    try {
      const linkExpense = Boolean(canRecordExpense && recordExpense);
      const res = await apiFetch<{ purchase: { purchaseNumber: string; items: { sku: string; quantity: number }[] }; message: string }>('/api/purchases', {
        method: 'POST',
        json: {
          supplierId, invoiceNumber: invoiceNumber || null, purchaseDate: purchaseDate || null, notes: notes || null, items, ...breakdownCosts,
          recordExpense: linkExpense,
          paidBy: linkExpense ? paidBy || null : null,
          bankAccountId: linkExpense ? bankAccountId || null : null,
          expenseTransactionId: linkExpense ? expenseTxnId || null : null,
        },
      });
      setLastResult({ purchaseNumber: res.purchase.purchaseNumber, units: res.purchase.items.reduce((s, i) => s + i.quantity, 0), total: totalValue, extra: extraCost, expenseRecorded: linkExpense });
      toast(res.message, 'success');
      for (const it of items) { const v = variantBySku.get(it.sku); if (v) invalidateProductQuickView(v.productId, v.id); }
      setInvoiceNumber(''); setNotes(''); setLines([newLine()]); setBreakdown(costBreakdownStrings()); setRecordExpense(false); setPaidBy(''); setBankAccountId((bankAccounts.find((b) => /hdfc/i.test(b.label)) ?? bankAccounts[0])?.id ?? ''); setExpenseTxnId('');
      router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not receive purchase.'); } finally { setBusy(false); }
  }

  return (
    <div>
      <PageHeader title="Purchase / Stock In" description="Record a supplier purchase and receive its items into stock. Each line creates a STOCK_IN ledger movement in one transaction." />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Receive a purchase</CardTitle>
            <CardDescription>All items in one purchase are received together. If any SKU is invalid or inactive, nothing is changed.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="space-y-4">
              {error ? <Alert variant="error">{error}</Alert> : null}
              {initialSku ? <Alert variant="info">SKU <span className="font-mono font-semibold">{initialSku}</span> is filled in below. Choose the supplier and quantity, then receive the purchase.</Alert> : null}
              {lastResult ? <Alert variant="success" title={`Purchase ${lastResult.purchaseNumber} received`}>Received {lastResult.units} unit(s) worth {formatCurrency(lastResult.total)} into stock. The stock balances and ledger are updated.{lastResult.expenseRecorded ? ' A STOCK expense was also recorded and linked to this purchase in Accounts.' : ''}{lastResult.extra > 0 ? ' Extra costs were saved to Accounts automatically.' : ''}</Alert> : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Supplier" htmlFor="pur-supplier" className="sm:col-span-2"><Select id="pur-supplier" required value={supplierId} onChange={(e) => setSupplierId(e.target.value)}><option value="">Select supplier…</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
                <Field label="Supplier invoice number (optional)" htmlFor="pur-invoice"><Input id="pur-invoice" value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} placeholder="Invoice / bill number" /></Field>
                <Field label="Purchase date" htmlFor="pur-date"><Input id="pur-date" type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} /></Field>
                <Field label="Notes (optional)" htmlFor="pur-notes" className="sm:col-span-2"><Textarea id="pur-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
              </div>

              {canRecordExpense ? (
                <div className="rounded-xl border border-neutral-200 bg-neutral-50/50 p-3.5">
                  <label className="flex cursor-pointer items-start gap-2.5 text-sm font-medium text-ink">
                    <Checkbox className="mt-0.5" checked={recordExpense} onChange={(e) => setRecordExpense(e.target.checked)} />
                    <span>Also record the goods value as a STOCK expense<span className="block text-xs font-normal text-neutral-500">The expense amount equals the goods total and stays linked to this purchase in Accounts. Extra costs below are always saved to Accounts automatically.</span></span>
                  </label>
                  {recordExpense ? (
                    <div className="mt-3 grid gap-3 sm:grid-cols-3">
                      <Field label="Paid by (optional)" htmlFor="pur-paid"><Input id="pur-paid" value={paidBy} onChange={(e) => setPaidBy(e.target.value)} placeholder="Partner or business" /></Field>
                      <Field label="Paid from (optional)" htmlFor="pur-bank">
                        <Select id="pur-bank" value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)}>
                          <option value="">Cash / not linked</option>
                          {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                        </Select>
                      </Field>
                      <Field label="Transaction ID (optional)" htmlFor="pur-txn"><Input id="pur-txn" value={expenseTxnId} onChange={(e) => setExpenseTxnId(e.target.value)} placeholder="Bank ref / UPI txn id" /></Field>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div>
                <div className="mb-2 flex items-center justify-between"><p className="field-label mb-0">Items to receive</p><Button type="button" size="sm" variant="secondary" onClick={() => setLines((p) => [...p, newLine()])}><Plus /> Add line</Button></div>
                <datalist id="purchase-sku-options">{variants.map((v) => <option key={v.id} value={v.sku}>{v.label}</option>)}</datalist>
                <div className="space-y-2">
                  {lines.map((l, idx) => {
                    const known = variantBySku.get(l.sku.trim().toUpperCase());
                    return (
                      <div key={l.key} className="rounded-xl border border-neutral-200 bg-neutral-50/50 p-3">
                        <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_92px_120px_36px] sm:items-end">
                          <Field label={`SKU (line ${idx + 1})`} htmlFor={`pur-sku-${l.key}`}><Input id={`pur-sku-${l.key}`} list="purchase-sku-options" value={l.sku} onChange={(e) => updateLine(l.key, { sku: e.target.value.toUpperCase() })} placeholder="Type or scan SKU" className="font-mono text-xs font-semibold" autoComplete="off" /></Field>
                          <Field label="Quantity" htmlFor={`pur-qty-${l.key}`}><Input id={`pur-qty-${l.key}`} type="number" min={1} step={1} value={l.quantity} onChange={(e) => updateLine(l.key, { quantity: e.target.value })} /></Field>
                          <Field label="Unit cost ₹" htmlFor={`pur-cost-${l.key}`}><Input id={`pur-cost-${l.key}`} type="number" min={0} step="0.01" value={l.unitCost} onChange={(e) => updateLine(l.key, { unitCost: e.target.value })} placeholder="0.00" /></Field>
                          <Button type="button" size="icon" variant="ghost" onClick={() => setLines((prev) => prev.length === 1 ? [newLine()] : prev.filter((x) => x.key !== l.key))} aria-label="Remove line"><Trash2 className="text-red-600" /></Button>
                        </div>
                        <p className="mt-1.5 text-xs text-neutral-500">{l.sku.trim() ? (known ? known.label : 'SKU not found in active variants. Check the code before receiving.') : 'Choose a SKU or scan the product barcode.'}{known && Number(l.quantity) > 0 ? ` · Line value ${formatCurrency(known.costPrice * Number(l.quantity))}` : ''}</p>
                      </div>
                    );
                  })}
                </div>
              </div>

              <CostBreakdownFields
                idPrefix="pur-cost"
                values={breakdown}
                onChange={(key, value) => setBreakdown((b) => ({ ...b, [key]: value }))}
                baseCost={totalValue}
                units={totalUnits}
                summaryLabel="Landed value"
              />
              <p className="text-xs text-neutral-500">Extra costs are saved to Accounts automatically under Transport, Packaging, Barcode supplies, or Other.</p>

              <div className="flex flex-col gap-2 rounded-xl bg-neutral-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-neutral-600"><strong className="text-ink">{totalUnits}</strong> unit(s) · goods {formatCurrency(totalValue)} · extra {formatCurrency(extraCost)} · landed <strong className="text-ink">{formatCurrency(landedValue)}</strong></p>
                <Button type="submit" loading={busy}><Truck /> Receive purchase into stock</Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent purchases</CardTitle>
            <CardDescription>Last 30 purchase receipts. Every line has a matching stock-in movement.</CardDescription>
          </CardHeader>
          <CardContent>
            {recent.rows.length === 0 ? <EmptyState title="No purchases received yet" description="Record your first purchase on the left to see it here." /> : (
              <div className="max-h-[640px] space-y-2.5 overflow-y-auto pr-1">
                {recent.rows.map((p) => (
                  <div key={p.id} className="rounded-xl border border-neutral-200 p-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div><p className="font-mono text-xs font-bold text-ink">{p.purchaseNumber}</p><p className="mt-0.5 text-sm font-semibold">{p.supplier}</p></div>
                      <div className="text-right"><p className="text-sm font-bold tabular-nums">{formatCurrency(p.totalAmount)}</p>{costBreakdownTotal(p) > 0 ? <p className="text-xs text-neutral-500">Landed {formatCurrency(p.totalAmount + costBreakdownTotal(p))}</p> : null}</div>
                    </div>
                    <p className="mt-1 text-xs text-neutral-500">{formatDate(p.purchaseDate)} · {p.invoiceNumber ? `Invoice ${p.invoiceNumber}` : 'No invoice number'} · by {p.createdBy}</p>
                    {costBreakdownTotal(p) > 0 ? <p className="mt-1 text-xs text-neutral-500">Breakdown: {COST_COMPONENTS.filter(({ key }) => p[key] > 0).map(({ key, label }) => `${label} ${formatCurrency(p[key])}`).join(' · ')}</p> : null}
                    <ul className="mt-2 space-y-1 border-t border-neutral-100 pt-2 text-xs text-neutral-600">
                      {p.items.map((i) => <li key={i.id} className="flex justify-between gap-3"><span className="truncate"><ProductQuickView variantId={i.variantId}><Link href={`/variants/${i.variantId}`} className="font-mono font-semibold text-neutral-800 hover:underline">{i.sku}</Link></ProductQuickView> · <ProductQuickView productId={i.productId}><Link href={`/products/${i.productId}`} className="hover:underline">{i.productName}</Link></ProductQuickView></span><span className="shrink-0 text-right font-semibold tabular-nums">{i.quantity} × {formatCurrency(i.unitCost)}{i.landedUnitCost !== null && i.landedUnitCost !== i.unitCost ? <span className="block text-[10px] font-normal text-neutral-500">Landed {formatCurrency(i.landedUnitCost)}</span> : null}</span></li>)}
                    </ul>
                    {p.notes ? <p className="mt-1.5 text-xs text-neutral-500">{p.notes}</p> : null}
                    {canAdjust ? (
                      <div className="mt-2 flex flex-wrap gap-2 border-t border-neutral-100 pt-2">
                        <Button type="button" size="sm" variant="secondary" onClick={() => setEditPurchase(p)}>Edit purchase</Button>
                        <Button type="button" size="sm" variant="ghost" className="text-red-600 hover:bg-red-50" onClick={() => setCancelPurchase(p)}>Cancel purchase</Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {editPurchase ? (
        <EditPurchaseDialog
          purchase={editPurchase}
          suppliers={suppliers}
          variants={variants}
          onClose={() => setEditPurchase(null)}
          onSaved={() => { setEditPurchase(null); router.refresh(); }}
        />
      ) : null}
      {cancelPurchase ? (
        <CancelPurchaseDialog
          purchase={cancelPurchase}
          onClose={() => setCancelPurchase(null)}
          onSaved={() => { setCancelPurchase(null); router.refresh(); }}
        />
      ) : null}
    </div>
  );
}
