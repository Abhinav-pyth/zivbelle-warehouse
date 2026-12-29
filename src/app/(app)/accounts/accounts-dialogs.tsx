'use client';

import * as React from 'react';
import { FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Alert } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch, apiUpload } from '@/lib/client';
import { LEDGER_KINDS, LEDGER_KIND_LABEL, EXPENSE_CATEGORIES } from '@/lib/account-math';

const CATEGORIES = EXPENSE_CATEGORIES;
const CATEGORY_LABEL: Record<string, string> = { STOCK: 'Stock', FURNITURE: 'Furniture', OFFICE: 'Office items', MANUFACTURING: 'Manufacturing', TRANSPORT: 'Transport', PACKAGING: 'Packaging', BARCODE_SUPPLIES: 'Barcode supplies', OTHER: 'Other' };
function money(n: number) { return `Rs. ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }

export interface InvestmentRow {
  id: string;
  partnerId: string | null;
  partnerName: string;
  kind: string;
  amount: number;
  transactionId: string | null;
  bankAccountId: string | null;
  bankAccountName: string | null;
  investedOn: string;
  notes: string | null;
}

export interface ExpenseRow {
  id: string;
  category: string;
  description: string;
  amount: number;
  transactionId: string | null;
  bankAccountId: string | null;
  bankAccountName: string | null;
  purchaseId: string | null;
  purchaseNumber: string | null;
  purchaseSupplier: string | null;
  manufacturerName: string | null;
  receiptUrl: string | null;
  receiptName: string | null;
  spentOn: string;
  paidBy: string | null;
  notes: string | null;
}

export interface PartnerRow {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
  isActive: boolean;
}

export interface BankAccountRow {
  id: string;
  accountHolder: string;
  bankName: string;
  branch: string | null;
  accountNumber: string;
  ifsc: string;
  accountType: string;
  upiId: string | null;
  openingBalance: number;
  notes: string | null;
  isPrimary: boolean;
}

export interface BankTransferRow {
  id: string;
  fromBankAccountId: string;
  fromBankAccountName: string;
  toBankAccountId: string;
  toBankAccountName: string;
  amount: number;
  transferredOn: string;
  transactionId: string | null;
  notes: string | null;
}

export interface PurchaseOption {
  id: string;
  purchaseNumber: string;
  purchaseDate: string;
  totalAmount: number;
  supplierName: string;
  expenseId: string | null;
  paidAmount: number;
}

export interface SalesMoneyRow {
  id: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  kind: string;
  amount: number;
  transactionId: string | null;
  bankAccountId: string | null;
  bankAccountName: string | null;
  occurredOn: string;
  notes: string | null;
}

export function InvestmentDialog({ partners, bankAccounts, initial, onClose, onSaved }: { partners: PartnerRow[]; bankAccounts: BankAccountRow[]; initial: InvestmentRow | null; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [partnerId, setPartnerId] = React.useState(initial?.partnerId ?? (partners[0]?.id ?? ''));
  const [partnerName, setPartnerName] = React.useState(initial?.partnerName ?? (partners[0]?.name ?? ''));
  const [kind, setKind] = React.useState(initial?.kind ?? 'INVESTMENT');
  const [amount, setAmount] = React.useState(initial ? String(initial.amount) : '');
  const [transactionId, setTransactionId] = React.useState(initial?.transactionId ?? '');
  const [bankAccountId, setBankAccountId] = React.useState(initial?.bankAccountId ?? (bankAccounts.find((b) => /hdfc/i.test(b.bankName ?? '')) ?? bankAccounts[0])?.id ?? '');
  const [investedOn, setInvestedOn] = React.useState(initial ? initial.investedOn.slice(0, 10) : new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = React.useState(initial?.notes ?? '');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (partnerId) {
      const p = partners.find((x) => x.id === partnerId);
      if (p) setPartnerName(p.name);
    }
  }, [partnerId, partners]);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const payload = { partnerId: partnerId || null, partnerName, kind, amount: Number(amount), transactionId: transactionId || null, bankAccountId: bankAccountId || null, investedOn, notes: notes || null };
      if (initial) await apiFetch(`/api/investments/${initial.id}`, { method: 'PATCH', json: payload });
      else await apiFetch('/api/investments', { method: 'POST', json: payload });
      toast(initial ? 'Ledger entry updated.' : 'Ledger entry recorded.', 'success'); onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={onClose} title={initial ? 'Edit ledger entry' : 'Add ledger entry'} size="md">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Field label="Type" htmlFor="inv-kind" hint="Investment = money put in by the partner. Capital returned and profit share paid = money paid out to the partner.">
          <Select id="inv-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
            {LEDGER_KINDS.map((k) => <option key={k} value={k}>{LEDGER_KIND_LABEL[k]}</option>)}
          </Select>
        </Field>
        <Field label="Partner" htmlFor="inv-partner">
          {partners.length > 0 ? (
            <Select id="inv-partner" value={partnerId} onChange={(e) => setPartnerId(e.target.value)}>
              <option value="">— Select partner —</option>
              {partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          ) : <Input id="inv-partner" required value={partnerName} onChange={(e) => setPartnerName(e.target.value)} placeholder="Partner name" />}
        </Field>
        {partners.length === 0 ? null : <p className="text-xs text-neutral-500">Or type a new partner name: <Input className="mt-1" value={partnerName} onChange={(e) => setPartnerName(e.target.value)} /></p>}
        <Field label={kind === 'INVESTMENT' ? 'Amount received (Rs.)' : 'Amount paid to partner (Rs.)'} htmlFor="inv-amount"><Input id="inv-amount" type="number" step="0.01" min="0" required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Bank account (optional)" htmlFor="inv-bank" hint="Leave empty for cash. Linked accounts include this entry in their balance.">
          <Select id="inv-bank" value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)}>
            <option value="">Cash / not linked</option>
            {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName} · {b.accountNumber}</option>)}
          </Select>
        </Field>
        <Field label="Transaction ID" htmlFor="inv-txn"><Input id="inv-txn" value={transactionId} onChange={(e) => setTransactionId(e.target.value)} placeholder="Bank ref / UPI txn id" /></Field>
        <Field label="Date" htmlFor="inv-date"><Input id="inv-date" type="date" value={investedOn} onChange={(e) => setInvestedOn(e.target.value)} /></Field>
        <Field label="Notes" htmlFor="inv-notes"><Textarea id="inv-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Save</Button></div>
      </form>
    </Dialog>
  );
}

export function ExpenseDialog({ bankAccounts, purchases, initial, onClose, onSaved }: { bankAccounts: BankAccountRow[]; purchases: PurchaseOption[]; initial: ExpenseRow | null; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [category, setCategory] = React.useState<string>(initial?.category ?? 'STOCK');
  const [description, setDescription] = React.useState(initial?.description ?? '');
  const [amount, setAmount] = React.useState(initial ? String(initial.amount) : '');
  const [transactionId, setTransactionId] = React.useState(initial?.transactionId ?? '');
  const [bankAccountId, setBankAccountId] = React.useState(initial?.bankAccountId ?? (bankAccounts.find((b) => /hdfc/i.test(b.bankName ?? '')) ?? bankAccounts[0])?.id ?? '');
  const [purchaseId, setPurchaseId] = React.useState(initial?.purchaseId ?? '');
  const [receiptUrl, setReceiptUrl] = React.useState<string | null>(initial?.receiptUrl ?? null);
  const [receiptName, setReceiptName] = React.useState<string | null>(initial?.receiptName ?? null);
  const [receiptBusy, setReceiptBusy] = React.useState(false);
  const [spentOn, setSpentOn] = React.useState(initial ? initial.spentOn.slice(0, 10) : new Date().toISOString().slice(0, 10));
  const [paidBy, setPaidBy] = React.useState(initial?.paidBy ?? '');
  const [notes, setNotes] = React.useState(initial?.notes ?? '');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const linkable = purchases.filter((p) => !p.expenseId || p.expenseId === initial?.id);

  function pickPurchase(id: string) {
    setPurchaseId(id);
    const p = purchases.find((x) => x.id === id);
    if (p && !initial) {
      if (!description) setDescription(`Stock purchase ${p.purchaseNumber} from ${p.supplierName}`);
      if (!amount) setAmount(String(p.totalAmount));
      setCategory('STOCK');
    }
  }

  /** Attach the bill file to the expense. The form fields are typed by the user. */
  async function handleBill(file: File) {
    setReceiptBusy(true); setError('');
    try {
      const res = await apiUpload<{ url: string; name: string }>('/api/expenses/receipt', file);
      setReceiptUrl(res.url); setReceiptName(res.name);
      toast('Bill attached.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not upload bill.');
    } finally { setReceiptBusy(false); }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const payload = {
        category, description, amount: Number(amount), transactionId: transactionId || null,
        bankAccountId: bankAccountId || null, purchaseId: purchaseId || null,
        receiptUrl, receiptName: receiptUrl ? receiptName : null,
        spentOn, paidBy: paidBy || null, notes: notes || null,
      };
      if (initial) await apiFetch(`/api/expenses/${initial.id}`, { method: 'PATCH', json: payload });
      else await apiFetch('/api/expenses', { method: 'POST', json: payload });
      toast(initial ? 'Expense updated.' : 'Expense recorded.', 'success'); onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={onClose} title={initial ? 'Edit expense' : 'Add expense'} size="md">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <div className="rounded-xl border border-dashed border-neutral-300 bg-neutral-50/60 p-3.5">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-ink"><FileText className="h-4 w-4" /> Attach bill (optional)</p>
          <p className="mt-0.5 text-xs text-neutral-500">Choose a bill photo or PDF to keep with this expense. Type the details below yourself.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={receiptBusy} aria-label="Attach bill" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleBill(f); e.target.value = ''; }} className="max-w-full" />
            {receiptBusy ? <span className="text-xs font-medium text-neutral-600">Uploading bill…</span> : null}
          </div>
        </div>
        <Field label="Category" htmlFor="exp-cat">
          <Select id="exp-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
          </Select>
        </Field>
        <Field label="Link to stock purchase (optional)" htmlFor="exp-purchase" hint="Linking a purchase shows its number on this expense and stops double entry.">
          <Select id="exp-purchase" value={purchaseId} onChange={(e) => pickPurchase(e.target.value)}>
            <option value="">Not linked</option>
            {linkable.map((p) => <option key={p.id} value={p.id}>{p.purchaseNumber} · {p.supplierName} · {money(p.totalAmount)}</option>)}
          </Select>
        </Field>
        <Field label="Description" htmlFor="exp-desc"><Input id="exp-desc" required value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label="Amount (Rs.)" htmlFor="exp-amount"><Input id="exp-amount" type="number" step="0.01" min="0" required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Paid from (optional)" htmlFor="exp-bank" hint="Linked accounts subtract this expense in their balance.">
          <Select id="exp-bank" value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)}>
            <option value="">Cash / not linked</option>
            {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName} · {b.accountNumber}</option>)}
          </Select>
        </Field>
        <Field label="Transaction ID" htmlFor="exp-txn"><Input id="exp-txn" value={transactionId} onChange={(e) => setTransactionId(e.target.value)} placeholder="Bank ref / UPI txn id" /></Field>
        <Field label="Date" htmlFor="exp-date"><Input id="exp-date" type="date" value={spentOn} onChange={(e) => setSpentOn(e.target.value)} /></Field>
        <Field label="Paid by" htmlFor="exp-paid"><Input id="exp-paid" value={paidBy} onChange={(e) => setPaidBy(e.target.value)} placeholder="Partner or business" /></Field>
        {receiptUrl ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <a href={receiptUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-ink underline underline-offset-2"><FileText className="h-4 w-4" />{receiptName ?? 'View bill'}</a>
            <Button type="button" size="sm" variant="ghost" onClick={() => { setReceiptUrl(null); setReceiptName(null); }}>Remove bill</Button>
          </div>
        ) : null}
        <Field label="Notes" htmlFor="exp-notes"><Textarea id="exp-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy} disabled={receiptBusy}>Save</Button></div>
      </form>
    </Dialog>
  );
}

export function PartnerDialog({ initial, onClose, onSaved }: { initial: PartnerRow | null; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [name, setName] = React.useState(initial?.name ?? '');
  const [phone, setPhone] = React.useState(initial?.phone ?? '');
  const [email, setEmail] = React.useState(initial?.email ?? '');
  const [notes, setNotes] = React.useState(initial?.notes ?? '');
  const [isActive, setIsActive] = React.useState(initial?.isActive ?? true);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const payload = { name, phone: phone || null, email: email || null, notes: notes || null, isActive };
      if (initial) await apiFetch(`/api/partners/${initial.id}`, { method: 'PATCH', json: payload });
      else await apiFetch('/api/partners', { method: 'POST', json: payload });
      toast(initial ? 'Partner updated.' : 'Partner added.', 'success'); onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={onClose} title={initial ? 'Edit partner' : 'Add partner'} size="md">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Field label="Name" htmlFor="pt-name"><Input id="pt-name" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Phone" htmlFor="pt-phone"><Input id="pt-phone" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <Field label="Email" htmlFor="pt-email"><Input id="pt-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Notes" htmlFor="pt-notes"><Textarea id="pt-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <Field label="Active" htmlFor="pt-active">
          <Select id="pt-active" value={isActive ? 'yes' : 'no'} onChange={(e) => setIsActive(e.target.value === 'yes')}>
            <option value="yes">Active</option><option value="no">Inactive</option>
          </Select>
        </Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Save</Button></div>
      </form>
    </Dialog>
  );
}

export function BankDialog({ initial, onClose, onSaved }: { initial: BankAccountRow | null; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [accountHolder, setAccountHolder] = React.useState(initial?.accountHolder ?? 'ZIVBELLE LIFESTYLE PRIVATE LIMITED');
  const [bankName, setBankName] = React.useState(initial?.bankName ?? '');
  const [branch, setBranch] = React.useState(initial?.branch ?? '');
  const [accountNumber, setAccountNumber] = React.useState(initial?.accountNumber ?? '');
  const [ifsc, setIfsc] = React.useState(initial?.ifsc ?? '');
  const [accountType, setAccountType] = React.useState(initial?.accountType ?? 'Current Account');
  const [upiId, setUpiId] = React.useState(initial?.upiId ?? '');
  const [openingBalance, setOpeningBalance] = React.useState(initial ? String(initial.openingBalance) : '0');
  const [notes, setNotes] = React.useState(initial?.notes ?? '');
  const [isPrimary, setIsPrimary] = React.useState(initial?.isPrimary ?? false);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const payload = { accountHolder, bankName, branch: branch || null, accountNumber, ifsc, accountType: accountType || null, upiId: upiId || null, openingBalance: Number(openingBalance || 0), notes: notes || null, isPrimary };
      if (initial) await apiFetch(`/api/bank-accounts/${initial.id}`, { method: 'PATCH', json: payload });
      else await apiFetch('/api/bank-accounts', { method: 'POST', json: payload });
      toast(initial ? 'Bank account updated.' : 'Bank account added.', 'success'); onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={onClose} title={initial ? 'Edit bank account' : 'Add bank account'} size="md">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Field label="Account holder" htmlFor="bk-holder"><Input id="bk-holder" required value={accountHolder} onChange={(e) => setAccountHolder(e.target.value)} /></Field>
        <Field label="Bank name" htmlFor="bk-bank"><Input id="bk-bank" required value={bankName} onChange={(e) => setBankName(e.target.value)} /></Field>
        <Field label="Branch" htmlFor="bk-branch"><Input id="bk-branch" value={branch} onChange={(e) => setBranch(e.target.value)} /></Field>
        <Field label="Account number" htmlFor="bk-acc"><Input id="bk-acc" required value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} /></Field>
        <Field label="IFSC" htmlFor="bk-ifsc"><Input id="bk-ifsc" required value={ifsc} onChange={(e) => setIfsc(e.target.value)} /></Field>
        <Field label="Account type" htmlFor="bk-type"><Input id="bk-type" value={accountType} onChange={(e) => setAccountType(e.target.value)} /></Field>
        <Field label="UPI ID" htmlFor="bk-upi"><Input id="bk-upi" value={upiId} onChange={(e) => setUpiId(e.target.value)} /></Field>
        <Field label="Opening balance (Rs.)" htmlFor="bk-opening" hint="The balance in this account before the entries recorded in this app."><Input id="bk-opening" type="number" step="0.01" value={openingBalance} onChange={(e) => setOpeningBalance(e.target.value)} /></Field>
        <Field label="Notes" htmlFor="bk-notes"><Textarea id="bk-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <Field label="Primary" htmlFor="bk-primary">
          <Select id="bk-primary" value={isPrimary ? 'yes' : 'no'} onChange={(e) => setIsPrimary(e.target.value === 'yes')}>
            <option value="no">No</option><option value="yes">Yes</option>
          </Select>
        </Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Save</Button></div>
      </form>
    </Dialog>
  );
}

export function TransferDialog({ bankAccounts, onClose, onSaved }: { bankAccounts: BankAccountRow[]; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [fromBankAccountId, setFromBankAccountId] = React.useState(bankAccounts[0]?.id ?? '');
  const [toBankAccountId, setToBankAccountId] = React.useState(bankAccounts[1]?.id ?? '');
  const [amount, setAmount] = React.useState('');
  const [transferredOn, setTransferredOn] = React.useState(new Date().toISOString().slice(0, 10));
  const [transactionId, setTransactionId] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('');
    if (fromBankAccountId === toBankAccountId) { setError('Choose two different bank accounts.'); return; }
    setBusy(true);
    try {
      await apiFetch('/api/bank-transfers', {
        method: 'POST',
        json: { fromBankAccountId, toBankAccountId, amount: Number(amount), transferredOn, transactionId: transactionId || null, notes: notes || null },
      });
      toast('Transfer recorded.', 'success'); onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={onClose} title="Transfer between bank accounts" size="md">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Field label="From account" htmlFor="tr-from">
          <Select id="tr-from" value={fromBankAccountId} onChange={(e) => setFromBankAccountId(e.target.value)}>
            {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName} · {b.accountNumber}</option>)}
          </Select>
        </Field>
        <Field label="To account" htmlFor="tr-to">
          <Select id="tr-to" value={toBankAccountId} onChange={(e) => setToBankAccountId(e.target.value)}>
            {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName} · {b.accountNumber}</option>)}
          </Select>
        </Field>
        <Field label="Amount (Rs.)" htmlFor="tr-amount"><Input id="tr-amount" type="number" step="0.01" min="0" required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Date" htmlFor="tr-date"><Input id="tr-date" type="date" value={transferredOn} onChange={(e) => setTransferredOn(e.target.value)} /></Field>
        <Field label="Transaction ID" htmlFor="tr-txn"><Input id="tr-txn" value={transactionId} onChange={(e) => setTransactionId(e.target.value)} placeholder="Bank ref / UPI txn id" /></Field>
        <Field label="Notes" htmlFor="tr-notes"><Textarea id="tr-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Save</Button></div>
      </form>
    </Dialog>
  );
}
