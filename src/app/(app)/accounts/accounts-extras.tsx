'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { CalendarClock, Landmark, PackageCheck, Plus, Repeat, Trash2, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Alert, EmptyState } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { EXPENSE_CATEGORIES, codSummary } from '@/lib/account-math';

export interface ExtraBank { id: string; bankName: string; accountNumber: string }
export interface ExtraPurchase { id: string; purchaseNumber: string; purchaseDate: string; totalAmount: number; supplierName: string; paidAmount: number }
export interface ExtraCod { id: string; courier: string; awbNumber: string | null; orderNumber: string | null; collectedAmount: number; settledAmount: number; collectedOn: string; settledOn: string | null; bankAccountId: string | null; transactionId: string | null; notes: string | null }
export interface ExtraRecurring { id: string; category: string; description: string; amount: number; bankAccountId: string | null; paidBy: string | null; dayOfMonth: number; nextRunOn: string; lastRunOn: string | null; isActive: boolean; notes: string | null }

const CATEGORY_LABEL: Record<string, string> = { STOCK: 'Stock', FURNITURE: 'Furniture', OFFICE: 'Office items', TRANSPORT: 'Transport', PACKAGING: 'Packaging', BARCODE_SUPPLIES: 'Barcode supplies', OTHER: 'Other' };
function money(n: number) { return `Rs. ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }
function day(d: string | null | undefined) { return d ? new Date(d).toLocaleDateString('en-IN') : '—'; }

export function AccountsExtras({ bankAccounts, purchases, cod, recurring, canWrite }: {
  bankAccounts: ExtraBank[]; purchases: ExtraPurchase[]; cod: ExtraCod[]; recurring: ExtraRecurring[]; canWrite: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [error, setError] = React.useState('');
  const [payPurchase, setPayPurchase] = React.useState<ExtraPurchase | null>(null);
  const [codOpen, setCodOpen] = React.useState(false);
  const [settleRow, setSettleRow] = React.useState<ExtraCod | null>(null);
  const [recOpen, setRecOpen] = React.useState(false);
  const [bankId, setBankId] = React.useState((bankAccounts.find((b) => /hdfc/i.test(b.bankName)) ?? bankAccounts[0])?.id ?? '');
  const [csv, setCsv] = React.useState('');
  const [fileName, setFileName] = React.useState('');
  const [checkBusy, setCheckBusy] = React.useState(false);
  const [checkResult, setCheckResult] = React.useState<{ lines: number; matched: number; unmatched: { date: string; description: string; amount: number; transactionId: string | null }[] } | null>(null);
  const bankName = React.useMemo(() => new Map(bankAccounts.map((b) => [b.id, b.bankName])), [bankAccounts]);

  const payable = React.useMemo(() => purchases.map((p) => ({ ...p, paid: p.paidAmount, due: Math.max(0, Math.round((p.totalAmount - p.paidAmount) * 100) / 100) })), [purchases]);
  const unpaid = payable.filter((p) => p.due > 0).sort((a, b) => b.due - a.due);
  const totalDue = unpaid.reduce((s, p) => s + p.due, 0);
  const supplierDue = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const p of unpaid) map.set(p.supplierName, (map.get(p.supplierName) ?? 0) + p.due);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [unpaid]);

  const codTotals = React.useMemo(() => codSummary(cod), [cod]);
  const codPending = codTotals.reduce((s, r) => s + r.pending, 0);

  async function remove(url: string, message: string) {
    setError('');
    try { await apiFetch(url, { method: 'DELETE' }); toast(message, 'success'); router.refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not remove.'); }
  }

  async function postDue() {
    setError('');
    try {
      const res = await apiFetch<{ posted: number; rules: number }>('/api/recurring-expenses/post', { method: 'POST', json: {} });
      toast(res.posted ? `${res.posted} recurring expense(s) posted.` : 'No recurring expense is due today.', res.posted ? 'success' : 'info');
      router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not post recurring expenses.'); }
  }

  async function loadStatementFile(f: File) {
    setError(''); setCheckResult(null); setFileName(''); setCsv('');
    if (!(f.type === 'text/csv' || /\.csv$/i.test(f.name))) {
      setError('Choose a CSV file. Export the statement as CSV from your bank.');
      return;
    }
    try {
      setCsv(await f.text());
      setFileName(f.name);
    } catch {
      setError('Could not read the CSV file.');
    }
  }

  async function runCheck(e: React.FormEvent) {
    e.preventDefault(); setError(''); setCheckResult(null); setCheckBusy(true);
    try {
      const res = await apiFetch<{ lines: number; matched: number; unmatched: { date: string; description: string; amount: number; transactionId: string | null }[] }>('/api/bank-accounts/statement-check', { method: 'POST', json: { bankAccountId: bankId, csv } });
      setCheckResult(res);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not check the statement.'); } finally { setCheckBusy(false); }
  }

  return (
    <div className="space-y-6">
      {error ? <Alert variant="error">{error}</Alert> : null}

      {/* Supplier payables */}
      <Card>
        <CardContent className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2"><PackageCheck className="h-4 w-4" /><h2 className="text-sm font-semibold text-ink">Supplier payables</h2></div>
            <p className="text-sm">Total still to pay: <strong className="tabular-nums">{money(totalDue)}</strong></p>
          </div>
          {supplierDue.length > 0 ? (
            <div className="mb-3 flex flex-wrap gap-2 text-xs">
              {supplierDue.map(([name, due]) => <span key={name} className="rounded-md bg-neutral-100 px-2.5 py-1">{name}: <strong className="tabular-nums">{money(due)}</strong></span>)}
            </div>
          ) : null}
          {payable.length === 0 ? <EmptyState icon={PackageCheck} title="No stock purchases yet" description="Record a purchase in Purchase / Stock In to see supplier payables." /> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Date</th><th>Purchase</th><th>Supplier</th><th className="text-right">Bill total</th><th className="text-right">Paid</th><th className="text-right">Balance due</th><th>Status</th>{canWrite ? <th className="text-right">Action</th> : null}</tr></thead>
                <tbody>
                  {payable.map((p) => (
                    <tr key={p.id}>
                      <td className="text-xs">{day(p.purchaseDate)}</td>
                      <td className="font-mono text-xs font-semibold">{p.purchaseNumber}</td>
                      <td>{p.supplierName}</td>
                      <td className="text-right tabular-nums">{money(p.totalAmount)}</td>
                      <td className="text-right tabular-nums">{money(p.paid)}</td>
                      <td className={`text-right font-semibold tabular-nums ${p.due > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>{money(p.due)}</td>
                      <td><Badge variant={p.due <= 0 ? 'muted' : p.paid > 0 ? 'warning' : 'danger'}>{p.due <= 0 ? 'Paid' : p.paid > 0 ? 'Partly paid' : 'Unpaid'}</Badge></td>
                      {canWrite ? <td className="text-right">{p.due > 0 ? <Button size="sm" variant="secondary" onClick={() => setPayPurchase(p)}>Record payment</Button> : <span className="text-xs text-neutral-400">—</span>}</td> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-2 text-xs text-neutral-500">A payment is saved as the linked STOCK expense of the purchase. The bank balance and expense total update together.</p>
        </CardContent>
      </Card>

      {/* COD settlements */}
      <Card>
        <CardContent className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2"><Truck className="h-4 w-4" /><h2 className="text-sm font-semibold text-ink">COD settlements</h2></div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm">Pending from couriers: <strong className={`tabular-nums ${codPending > 0 ? 'text-amber-700' : ''}`}>{money(codPending)}</strong></p>
              {canWrite ? <Button size="sm" variant="secondary" onClick={() => setCodOpen(true)}><Plus className="h-4 w-4" /> Add COD record</Button> : null}
            </div>
          </div>
          {codTotals.length > 0 ? (
            <div className="mb-3 flex flex-wrap gap-2 text-xs">
              {codTotals.map((r) => <span key={r.courier} className="rounded-md bg-neutral-100 px-2.5 py-1">{r.courier}: collected {money(r.collected)} · settled {money(r.settled)} · pending <strong className="tabular-nums">{money(r.pending)}</strong></span>)}
            </div>
          ) : null}
          {cod.length === 0 ? <EmptyState icon={Truck} title="No COD records" description="Record what a courier collects for COD orders and what it pays to the bank." /> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Collected</th><th>Courier</th><th>AWB / Order</th><th className="text-right">Collected</th><th className="text-right">Settled</th><th className="text-right">Pending</th><th>Bank</th>{canWrite ? <th className="text-right">Actions</th> : null}</tr></thead>
                <tbody>
                  {cod.map((c) => {
                    const pending = Math.round((c.collectedAmount - c.settledAmount) * 100) / 100;
                    return (
                      <tr key={c.id}>
                        <td className="text-xs">{day(c.collectedOn)}</td>
                        <td className="font-semibold">{c.courier}</td>
                        <td className="text-xs">{c.awbNumber ?? '—'}{c.orderNumber ? ` · ${c.orderNumber}` : ''}</td>
                        <td className="text-right tabular-nums">{money(c.collectedAmount)}</td>
                        <td className="text-right tabular-nums">{money(c.settledAmount)}</td>
                        <td className={`text-right font-semibold tabular-nums ${pending > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>{money(pending)}</td>
                        <td className="text-xs">{c.bankAccountId ? bankName.get(c.bankAccountId) ?? '—' : '—'}</td>
                        {canWrite ? <td className="text-right">
                          {pending > 0 ? <Button size="sm" variant="secondary" onClick={() => setSettleRow(c)}>Settle</Button> : null}
                          <Button size="icon" variant="ghost" onClick={() => remove(`/api/cod-settlements/${c.id}`, 'COD record removed.')} aria-label="Remove COD record"><Trash2 className="h-4 w-4 text-red-600" /></Button>
                        </td> : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recurring expenses */}
      <Card>
        <CardContent className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2"><Repeat className="h-4 w-4" /><h2 className="text-sm font-semibold text-ink">Recurring expenses</h2></div>
            {canWrite ? (
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={postDue}><CalendarClock className="h-4 w-4" /> Post due now</Button>
                <Button size="sm" variant="secondary" onClick={() => setRecOpen(true)}><Plus className="h-4 w-4" /> Add recurring</Button>
              </div>
            ) : null}
          </div>
          {recurring.length === 0 ? <EmptyState icon={Repeat} title="No recurring expenses" description="Add rent, salary or internet. Post due now creates the expense for the current month." /> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Description</th><th>Category</th><th className="text-right">Amount</th><th>Day</th><th>Next run</th><th>Bank</th><th>Status</th>{canWrite ? <th className="text-right">Actions</th> : null}</tr></thead>
                <tbody>
                  {recurring.map((r) => (
                    <tr key={r.id}>
                      <td className="font-semibold">{r.description}{r.paidBy ? <span className="block text-xs font-normal text-neutral-500">Paid by {r.paidBy}</span> : null}</td>
                      <td><Badge variant="muted">{CATEGORY_LABEL[r.category] ?? r.category}</Badge></td>
                      <td className="text-right tabular-nums">{money(r.amount)}</td>
                      <td>{r.dayOfMonth}</td>
                      <td className="text-xs">{day(r.nextRunOn)}</td>
                      <td className="text-xs">{r.bankAccountId ? bankName.get(r.bankAccountId) ?? '—' : 'Cash'}</td>
                      <td><Badge variant={r.isActive ? 'muted' : 'outline'}>{r.isActive ? 'Active' : 'Paused'}</Badge></td>
                      {canWrite ? <td className="text-right">
                        <Button size="sm" variant="ghost" onClick={async () => { setError(''); try { await apiFetch(`/api/recurring-expenses/${r.id}`, { method: 'PATCH', json: { isActive: !r.isActive } }); router.refresh(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not update.'); } }}>{r.isActive ? 'Pause' : 'Resume'}</Button>
                        <Button size="icon" variant="ghost" onClick={() => remove(`/api/recurring-expenses/${r.id}`, 'Recurring expense removed.')} aria-label="Remove recurring expense"><Trash2 className="h-4 w-4 text-red-600" /></Button>
                      </td> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Bank statement check */}
      <Card>
        <CardContent className="p-5">
          <div className="mb-2 flex items-center gap-2"><Landmark className="h-4 w-4" /><h2 className="text-sm font-semibold text-ink">Bank statement check</h2></div>
          <p className="mb-3 text-xs text-neutral-500">Upload a bank statement CSV exported from your bank. CSV columns: date, description, amount (money in positive, money out negative), transaction id (optional). The check finds which statement lines match the records of one bank account.</p>
          <form onSubmit={runCheck} className="grid gap-3 sm:grid-cols-[260px_minmax(0,1fr)_auto] sm:items-end">
            <Field label="Bank account" htmlFor="st-bank"><Select id="st-bank" value={bankId} onChange={(e) => setBankId(e.target.value)}>{bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName} · {b.accountNumber}</option>)}</Select></Field>
            <Field label="Statement file (CSV)" htmlFor="st-file">
              <Input id="st-file" type="file" accept=".csv,text/csv" onChange={(e) => { const f = e.target.files?.[0]; if (f) void loadStatementFile(f); e.target.value = ''; }} />
            </Field>
            <Button type="submit" loading={checkBusy} disabled={!csv || !bankId}>Check statement</Button>
          </form>
          {fileName ? <p className="mt-1 text-xs text-neutral-500">Loaded: {fileName}</p> : null}
          {checkResult ? (
            <div className="mt-3 rounded-lg border border-neutral-200 p-3 text-sm">
              <p><strong>{checkResult.matched}</strong> of {checkResult.lines} statement lines match a recorded entry. <strong className={checkResult.unmatched.length ? 'text-amber-700' : 'text-emerald-700'}>{checkResult.unmatched.length} unmatched</strong>.</p>
              {checkResult.unmatched.length ? (
                <ul className="mt-2 space-y-1 text-xs text-neutral-700">
                  {checkResult.unmatched.slice(0, 50).map((u, i) => <li key={i}>{u.date} · {u.description || '—'} · <span className="font-mono">{u.amount}</span>{u.transactionId ? ` · ${u.transactionId}` : ''}</li>)}
                </ul>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {payPurchase ? <PaymentDialog purchase={payPurchase} bankAccounts={bankAccounts} onClose={() => setPayPurchase(null)} onSaved={() => { setPayPurchase(null); router.refresh(); }} /> : null}
      {codOpen ? <CodDialog bankAccounts={bankAccounts} onClose={() => setCodOpen(false)} onSaved={() => { setCodOpen(false); router.refresh(); }} /> : null}
      {settleRow ? <SettleDialog row={settleRow} bankAccounts={bankAccounts} pending={settleRow.collectedAmount - settleRow.settledAmount} onClose={() => setSettleRow(null)} onSaved={() => { setSettleRow(null); router.refresh(); }} /> : null}
      {recOpen ? <RecurringDialog bankAccounts={bankAccounts} onClose={() => setRecOpen(false)} onSaved={() => { setRecOpen(false); router.refresh(); }} /> : null}
    </div>
  );
}

function PaymentDialog({ purchase, bankAccounts, onClose, onSaved }: { purchase: ExtraPurchase; bankAccounts: ExtraBank[]; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const due = Math.max(0, Math.round((purchase.totalAmount - purchase.paidAmount) * 100) / 100);
  const [amount, setAmount] = React.useState(String(due));
  const [bankAccountId, setBankAccountId] = React.useState((bankAccounts.find((b) => /hdfc/i.test(b.bankName)) ?? bankAccounts[0])?.id ?? '');
  const [transactionId, setTransactionId] = React.useState('');
  const [paidOn, setPaidOn] = React.useState(new Date().toISOString().slice(0, 10));
  const [paidBy, setPaidBy] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      await apiFetch(`/api/purchases/${purchase.id}/payment`, { method: 'POST', json: { amount: Number(amount), bankAccountId: bankAccountId || null, transactionId: transactionId || null, paidOn, paidBy: paidBy || null, notes: notes || null } });
      toast('Supplier payment recorded.', 'success'); onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save payment.'); } finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={onClose} title={`Pay ${purchase.purchaseNumber}`} description={`${purchase.supplierName} · balance due ${money(due)}`} size="md">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Field label="Amount paid (Rs.)" htmlFor="pay-amount" hint="Enter less than the balance for a part payment."><Input id="pay-amount" type="number" step="0.01" min="0" max={due} required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Paid from (optional)" htmlFor="pay-bank"><Select id="pay-bank" value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)}><option value="">Cash / not linked</option>{bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName} · {b.accountNumber}</option>)}</Select></Field>
        <Field label="Transaction ID" htmlFor="pay-txn"><Input id="pay-txn" value={transactionId} onChange={(e) => setTransactionId(e.target.value)} placeholder="Bank ref / UPI txn id" /></Field>
        <Field label="Date" htmlFor="pay-date"><Input id="pay-date" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></Field>
        <Field label="Paid by" htmlFor="pay-by"><Input id="pay-by" value={paidBy} onChange={(e) => setPaidBy(e.target.value)} placeholder="Partner or business" /></Field>
        <Field label="Notes" htmlFor="pay-notes"><Textarea id="pay-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Save payment</Button></div>
      </form>
    </Dialog>
  );
}

function CodDialog({ bankAccounts, onClose, onSaved }: { bankAccounts: ExtraBank[]; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [courier, setCourier] = React.useState('');
  const [awbNumber, setAwbNumber] = React.useState('');
  const [orderNumber, setOrderNumber] = React.useState('');
  const [collectedAmount, setCollectedAmount] = React.useState('');
  const [settledAmount, setSettledAmount] = React.useState('0');
  const [collectedOn, setCollectedOn] = React.useState(new Date().toISOString().slice(0, 10));
  const [bankAccountId, setBankAccountId] = React.useState((bankAccounts.find((b) => /hdfc/i.test(b.bankName)) ?? bankAccounts[0])?.id ?? '');
  const [transactionId, setTransactionId] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      await apiFetch('/api/cod-settlements', { method: 'POST', json: { courier, awbNumber: awbNumber || null, orderNumber: orderNumber || null, collectedAmount: Number(collectedAmount), settledAmount: Number(settledAmount || 0), collectedOn, bankAccountId: bankAccountId || null, transactionId: transactionId || null, notes: notes || null } });
      toast('COD record added.', 'success'); onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save COD record.'); } finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={onClose} title="Add COD record" description="Money a courier collected from customers. Enter the settled amount only when the courier has paid it into the bank." size="md">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Field label="Courier" htmlFor="cod-courier"><Input id="cod-courier" required value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="Delhivery, Blue Dart…" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="AWB (optional)" htmlFor="cod-awb"><Input id="cod-awb" value={awbNumber} onChange={(e) => setAwbNumber(e.target.value)} /></Field>
          <Field label="Order number (optional)" htmlFor="cod-order"><Input id="cod-order" value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} /></Field>
          <Field label="Collected from customers (Rs.)" htmlFor="cod-collected"><Input id="cod-collected" type="number" step="0.01" min="0" required value={collectedAmount} onChange={(e) => setCollectedAmount(e.target.value)} /></Field>
          <Field label="Settled to bank (Rs.)" htmlFor="cod-settled"><Input id="cod-settled" type="number" step="0.01" min="0" value={settledAmount} onChange={(e) => setSettledAmount(e.target.value)} /></Field>
          <Field label="Collected on" htmlFor="cod-date"><Input id="cod-date" type="date" value={collectedOn} onChange={(e) => setCollectedOn(e.target.value)} /></Field>
          <Field label="Bank account" htmlFor="cod-bank"><Select id="cod-bank" value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)}><option value="">Cash / not linked</option>{bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName} · {b.accountNumber}</option>)}</Select></Field>
        </div>
        <Field label="Transaction ID" htmlFor="cod-txn"><Input id="cod-txn" value={transactionId} onChange={(e) => setTransactionId(e.target.value)} placeholder="Bank ref / UPI txn id" /></Field>
        <Field label="Notes" htmlFor="cod-notes"><Textarea id="cod-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Save COD record</Button></div>
      </form>
    </Dialog>
  );
}

function SettleDialog({ row, bankAccounts, pending, onClose, onSaved }: { row: ExtraCod; bankAccounts: ExtraBank[]; pending: number; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [amount, setAmount] = React.useState(String(Math.round(pending * 100) / 100));
  const [bankAccountId, setBankAccountId] = React.useState(row.bankAccountId ?? (bankAccounts.find((b) => /hdfc/i.test(b.bankName)) ?? bankAccounts[0])?.id ?? '');
  const [transactionId, setTransactionId] = React.useState('');
  const [settledOn, setSettledOn] = React.useState(new Date().toISOString().slice(0, 10));
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      await apiFetch(`/api/cod-settlements/${row.id}`, { method: 'PATCH', json: { amount: Number(amount), bankAccountId: bankAccountId || null, transactionId: transactionId || null, settledOn } });
      toast('COD settlement recorded.', 'success'); onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save settlement.'); } finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={onClose} title={`Settle COD · ${row.courier}`} description={`Pending ${money(pending)}`} size="md">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Field label="Amount received in bank (Rs.)" htmlFor="set-amount"><Input id="set-amount" type="number" step="0.01" min="0" max={pending} required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Bank account" htmlFor="set-bank"><Select id="set-bank" value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)}><option value="">Cash / not linked</option>{bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName} · {b.accountNumber}</option>)}</Select></Field>
        <Field label="Transaction ID" htmlFor="set-txn"><Input id="set-txn" value={transactionId} onChange={(e) => setTransactionId(e.target.value)} placeholder="Bank ref / UPI txn id" /></Field>
        <Field label="Date" htmlFor="set-date"><Input id="set-date" type="date" value={settledOn} onChange={(e) => setSettledOn(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Save settlement</Button></div>
      </form>
    </Dialog>
  );
}

function RecurringDialog({ bankAccounts, onClose, onSaved }: { bankAccounts: ExtraBank[]; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [category, setCategory] = React.useState('OFFICE');
  const [description, setDescription] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [dayOfMonth, setDayOfMonth] = React.useState('1');
  const [bankAccountId, setBankAccountId] = React.useState((bankAccounts.find((b) => /hdfc/i.test(b.bankName)) ?? bankAccounts[0])?.id ?? '');
  const [paidBy, setPaidBy] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      await apiFetch('/api/recurring-expenses', { method: 'POST', json: { category, description, amount: Number(amount), dayOfMonth: Number(dayOfMonth), bankAccountId: bankAccountId || null, paidBy: paidBy || null, notes: notes || null } });
      toast('Recurring expense added. Use Post due now to create it when due.', 'success'); onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save recurring expense.'); } finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={onClose} title="Add recurring expense" description="Rent, salary, internet. Post due now creates a normal expense once it is due." size="md">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Field label="Description" htmlFor="rec-desc"><Input id="rec-desc" required value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Shop rent, staff salary…" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category" htmlFor="rec-cat"><Select id="rec-cat" value={category} onChange={(e) => setCategory(e.target.value)}>{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</Select></Field>
          <Field label="Amount (Rs.)" htmlFor="rec-amount"><Input id="rec-amount" type="number" step="0.01" min="0" required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Day of month (1–28)" htmlFor="rec-day"><Input id="rec-day" type="number" min="1" max="28" required value={dayOfMonth} onChange={(e) => setDayOfMonth(e.target.value)} /></Field>
          <Field label="Paid from" htmlFor="rec-bank"><Select id="rec-bank" value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)}><option value="">Cash / not linked</option>{bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName} · {b.accountNumber}</option>)}</Select></Field>
          <Field label="Paid by (optional)" htmlFor="rec-by"><Input id="rec-by" value={paidBy} onChange={(e) => setPaidBy(e.target.value)} /></Field>
        </div>
        <Field label="Notes" htmlFor="rec-notes"><Textarea id="rec-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Save recurring expense</Button></div>
      </form>
    </Dialog>
  );
}
