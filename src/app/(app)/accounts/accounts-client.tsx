'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeftRight, Building2, Download, ExternalLink, FileText, HandCoins, Landmark, Pencil, Plus, Search, Trash2, Wallet, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch, apiUpload } from '@/lib/client';
import { toCsv } from '@/lib/tabular';
import { LEDGER_KINDS, LEDGER_KIND_LABEL, EXPENSE_CATEGORIES, SALES_MONEY_LABEL, bankAccountBalance, partnerLedger, salesMoneySummary } from '@/lib/account-math';
import type { ExtraCod, ExtraPurchase, ExtraRecurring } from './accounts-extras';

const AccountsExtras = dynamic(() => import('./accounts-extras').then((m) => m.AccountsExtras), {
  loading: () => <div className="h-48 animate-pulse rounded-2xl border border-neutral-200 bg-white" />,
});

interface InvestmentRow {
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

interface ExpenseRow {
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

interface PartnerRow {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
  isActive: boolean;
}

interface BankAccountRow {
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

interface BankTransferRow {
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

interface PurchaseOption {
  id: string;
  purchaseNumber: string;
  purchaseDate: string;
  totalAmount: number;
  supplierName: string;
  expenseId: string | null;
  paidAmount: number;
}

interface SalesMoneyRow {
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

const CATEGORIES = EXPENSE_CATEGORIES;
const CATEGORY_LABEL: Record<string, string> = { STOCK: 'Stock', FURNITURE: 'Furniture', OFFICE: 'Office items', MANUFACTURING: 'Manufacturing', OTHER: 'Other' };

function money(n: number) { return `Rs. ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }

export function AccountsClient({ initial, canWrite }: {
  initial: {
    investments: InvestmentRow[];
    expenses: ExpenseRow[];
    partners: PartnerRow[];
    bankAccounts: BankAccountRow[];
    bankTransfers: BankTransferRow[];
    purchases: PurchaseOption[];
    sales: SalesMoneyRow[];
    cod: ExtraCod[];
    recurring: ExtraRecurring[];
  };
  canWrite: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const urlFilter = (key: string) => searchParams.get(key) ?? '';

  const investments = initial.investments;
  const expenses = initial.expenses;
  const partners = initial.partners;
  const bankAccounts = initial.bankAccounts;
  const transfers = initial.bankTransfers;
  const purchases = initial.purchases;
  const sales = initial.sales;

  // dialogs
  const [invOpen, setInvOpen] = React.useState(false);
  const [expOpen, setExpOpen] = React.useState(false);
  const [editingInv, setEditingInv] = React.useState<InvestmentRow | null>(null);
  const [editingExp, setEditingExp] = React.useState<ExpenseRow | null>(null);
  const [partnerOpen, setPartnerOpen] = React.useState(false);
  const [editingPartner, setEditingPartner] = React.useState<PartnerRow | null>(null);
  const [bankOpen, setBankOpen] = React.useState(false);
  const [editingBank, setEditingBank] = React.useState<BankAccountRow | null>(null);
  const [transferOpen, setTransferOpen] = React.useState(false);

  // filters (saved in the page link, so a refresh or shared link keeps them)
  const [invKind, setInvKind] = React.useState(() => urlFilter('ik'));
  const [invPartner, setInvPartner] = React.useState(() => urlFilter('ip'));
  const [invFrom, setInvFrom] = React.useState(() => urlFilter('if'));
  const [invTo, setInvTo] = React.useState(() => urlFilter('it'));
  const [invQ, setInvQ] = React.useState(() => urlFilter('iq'));
  const [expCategory, setExpCategory] = React.useState(() => urlFilter('ec'));
  const [expPaidBy, setExpPaidBy] = React.useState(() => urlFilter('ep'));
  const [expBank, setExpBank] = React.useState(() => urlFilter('eb'));
  const [expFrom, setExpFrom] = React.useState(() => urlFilter('ef'));
  const [expTo, setExpTo] = React.useState(() => urlFilter('et'));
  const [expQ, setExpQ] = React.useState(() => urlFilter('eq'));

  React.useEffect(() => {
    const params = new URLSearchParams();
    const pairs: [string, string][] = [['ik', invKind], ['ip', invPartner], ['if', invFrom], ['it', invTo], ['iq', invQ], ['ec', expCategory], ['ep', expPaidBy], ['eb', expBank], ['ef', expFrom], ['et', expTo], ['eq', expQ]];
    for (const [k, v] of pairs) if (v) params.set(k, v);
    const qs = params.toString();
    window.history.replaceState(null, '', `/accounts${qs ? `?${qs}` : ''}`);
  }, [invKind, invPartner, invFrom, invTo, invQ, expCategory, expPaidBy, expBank, expFrom, expTo, expQ]);

  const filteredInv = React.useMemo(() => investments.filter((i) => {
    if (invKind && i.kind !== invKind) return false;
    if (invPartner && i.partnerName !== invPartner) return false;
    if (invFrom && new Date(i.investedOn) < new Date(invFrom)) return false;
    if (invTo && new Date(i.investedOn) > new Date(invTo + 'T23:59:59')) return false;
    if (invQ) {
      const q = invQ.toLowerCase();
      if (![i.partnerName, i.notes ?? '', i.transactionId ?? ''].join(' ').toLowerCase().includes(q)) return false;
    }
    return true;
  }), [investments, invKind, invPartner, invFrom, invTo, invQ]);

  const filteredExp = React.useMemo(() => expenses.filter((e) => {
    if (expCategory && e.category !== expCategory) return false;
    if (expPaidBy && (e.paidBy ?? '') !== expPaidBy) return false;
    if (expBank === 'none' && e.bankAccountId) return false;
    if (expBank && expBank !== 'none' && e.bankAccountId !== expBank) return false;
    if (expFrom && new Date(e.spentOn) < new Date(expFrom)) return false;
    if (expTo && new Date(e.spentOn) > new Date(expTo + 'T23:59:59')) return false;
    if (expQ) {
      const q = expQ.toLowerCase();
      if (![e.description, e.notes ?? '', e.paidBy ?? '', e.transactionId ?? '', e.purchaseNumber ?? '', e.purchaseSupplier ?? '', e.manufacturerName ?? ''].join(' ').toLowerCase().includes(q)) return false;
    }
    return true;
  }), [expenses, expCategory, expPaidBy, expBank, expFrom, expTo, expQ]);

  const totalInvested = investments.filter((i) => i.kind === 'INVESTMENT').reduce((s, i) => s + i.amount, 0);
  const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
  const balance = totalInvested - totalExpenses;
  const salesTotals = React.useMemo(() => salesMoneySummary(sales), [sales]);
  const netProfit = salesTotals.net - totalExpenses;

  const ledger = React.useMemo(() => partnerLedger(investments), [investments]);
  const ledgerByName = React.useMemo(() => new Map(ledger.map((r) => [r.partnerName, r])), [ledger]);

  const bankSummaries = bankAccounts.map((b) => ({
    account: b,
    ...bankAccountBalance({ openingBalance: b.openingBalance, accountId: b.id, investments, expenses, transfers, sales, cod: initial.cod.map((c) => ({ settledAmount: c.settledAmount, bankAccountId: c.bankAccountId })) }),
  }));
  const totalBankBalance = bankSummaries.reduce((s, x) => s + x.balance, 0);

  const expByCategory = React.useMemo(() => CATEGORIES.map((c) => ({ c, total: expenses.filter((e) => e.category === c).reduce((s, e) => s + e.amount, 0) })), [expenses]);
  const paidByOptions = React.useMemo(() => Array.from(new Set(expenses.map((e) => e.paidBy).filter(Boolean) as string[])).sort(), [expenses]);

  function exportExpenses() {
    const cols = [
      { key: 'date', label: 'Date' }, { key: 'category', label: 'Category' }, { key: 'description', label: 'Description' },
      { key: 'manufacturer', label: 'Manufacturer' }, { key: 'txn', label: 'Txn ID' }, { key: 'paidBy', label: 'Paid by' },
      { key: 'bank', label: 'Bank' }, { key: 'amount', label: 'Amount' }, { key: 'notes', label: 'Notes' },
    ];
    const rows = filteredExp.map((e) => ({
      date: new Date(e.spentOn).toLocaleDateString('en-IN'),
      category: CATEGORY_LABEL[e.category] ?? e.category,
      description: e.description,
      manufacturer: e.manufacturerName ?? '',
      txn: e.transactionId ?? '',
      paidBy: e.paidBy ?? '',
      bank: e.bankAccountName ?? '',
      amount: e.amount,
      notes: e.notes ?? '',
    }));
    const csv = toCsv(cols, rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'expenses.csv'; a.click();
    URL.revokeObjectURL(url);
  }

  async function remove(url: string, message: string) {
    setBusy(true);
    try { await apiFetch(url, { method: 'DELETE' }); toast(message, 'success'); router.refresh(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Could not remove.', 'error'); } finally { setBusy(false); }
  }

  return (
    <div>
      <PageHeader title="Accounts" description="Partner ledger, business expenses, bank balances, partners and bank accounts." actions={canWrite ? (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => { setEditingInv(null); setInvOpen(true); }}><Plus /> Add ledger entry</Button>
          <Button variant="secondary" onClick={() => { setEditingExp(null); setExpOpen(true); }}><Plus /> Add expense</Button>
          <Button variant="secondary" onClick={() => { setEditingPartner(null); setPartnerOpen(true); }}><Plus /> Add partner</Button>
          <Button variant="secondary" onClick={() => { setEditingBank(null); setBankOpen(true); }}><Plus /> Add bank account</Button>
        </div>
      ) : null} />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 min-[1800px]:grid-cols-6">
        <Card><CardContent className="p-5"><p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Total invested</p><p className="mt-1 text-2xl font-bold tabular-nums text-ink">{money(totalInvested)}</p></CardContent></Card>
        <Card><CardContent className="p-5"><p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Sales income</p><p className="mt-1 text-2xl font-bold tabular-nums text-emerald-600">{money(salesTotals.income)}</p></CardContent></Card>
        <Card><CardContent className="p-5"><p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Total expenses</p><p className="mt-1 text-2xl font-bold tabular-nums text-ink">{money(totalExpenses + salesTotals.courierFees + salesTotals.refunds)}</p><p className="mt-0.5 text-[11px] text-neutral-500">Bills {money(totalExpenses)} · courier + refunds {money(salesTotals.courierFees + salesTotals.refunds)}</p></CardContent></Card>
        <Card><CardContent className="p-5"><p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Balance</p><p className={`mt-1 text-2xl font-bold tabular-nums ${balance >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{money(balance)}</p></CardContent></Card>
        <Card><CardContent className="p-5"><p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Net profit</p><p className={`mt-1 text-2xl font-bold tabular-nums ${netProfit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{money(netProfit)}</p><p className="mt-0.5 text-[11px] text-neutral-500">Sales net minus bills</p></CardContent></Card>
        <Card><CardContent className="p-5"><p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Bank balance</p><p className={`mt-1 text-2xl font-bold tabular-nums ${totalBankBalance >= 0 ? 'text-ink' : 'text-red-600'}`}>{money(totalBankBalance)}</p></CardContent></Card>
      </div>

      {/* Partner ledger summary */}
      {ledger.length > 0 ? (
        <Card className="mb-6">
          <CardContent className="p-5">
            <h2 className="mb-3 text-sm font-semibold text-ink">Partner ledger</h2>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Partner</th><th className="text-right">Invested</th><th className="text-right">Capital returned</th><th className="text-right">Profit share paid</th><th className="text-right">Net capital held</th></tr></thead>
                <tbody>
                  {ledger.map((r) => (
                    <tr key={r.partnerName}>
                      <td className="font-semibold">{r.partnerName}</td>
                      <td className="text-right tabular-nums">{money(r.invested)}</td>
                      <td className="text-right tabular-nums">{money(r.returned)}</td>
                      <td className="text-right tabular-nums">{money(r.profitShare)}</td>
                      <td className={`text-right font-semibold tabular-nums ${r.netCapital < 0 ? 'text-red-600' : ''}`}>{money(r.netCapital)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-neutral-500">Net capital held is the money a partner put in minus the capital returned to them.</p>
          </CardContent>
        </Card>
      ) : null}

      {/* Bank accounts */}
      <Card className="mb-6">
        <CardContent className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2"><Landmark className="h-4 w-4" /><h2 className="text-sm font-semibold text-ink">Bank accounts</h2></div>
            {canWrite && bankAccounts.length >= 2 ? <Button size="sm" variant="secondary" onClick={() => setTransferOpen(true)}><ArrowLeftRight className="h-4 w-4" /> Transfer between accounts</Button> : null}
          </div>
          {bankAccounts.length === 0 ? <EmptyState icon={Landmark} title="No bank accounts" description="Add the business bank account details." /> : (
            <div className="grid gap-3 sm:grid-cols-2">
              {bankSummaries.map(({ account: b, openingBalance, moneyIn, moneyOut, balance: bankBal }) => (
                <div key={b.id} className="rounded-lg border border-neutral-200 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-ink">{b.bankName}{b.isPrimary ? <Badge variant="muted" className="ml-2">Primary</Badge> : null}</p>
                      <p className="text-xs text-neutral-500">{b.accountType} · {b.branch ?? '—'}</p>
                    </div>
                    {canWrite ? (
                      <div className="flex gap-1">
                        <Button size="icon" variant="ghost" onClick={() => { setEditingBank(b); setBankOpen(true); }} aria-label="Edit bank account"><Pencil className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" onClick={() => remove(`/api/bank-accounts/${b.id}`, 'Bank account removed.')} disabled={busy} aria-label="Remove bank account"><Trash2 className="text-red-600 h-4 w-4" /></Button>
                      </div>
                    ) : null}
                  </div>
                  <dl className="mt-3 space-y-1 text-sm">
                    <div className="flex justify-between gap-2"><dt className="text-neutral-500">Holder</dt><dd className="text-right font-medium">{b.accountHolder}</dd></div>
                    <div className="flex justify-between gap-2"><dt className="text-neutral-500">Account no.</dt><dd className="text-right font-mono">{b.accountNumber}</dd></div>
                    <div className="flex justify-between gap-2"><dt className="text-neutral-500">IFSC</dt><dd className="text-right font-mono">{b.ifsc}</dd></div>
                    {b.upiId ? <div className="flex justify-between gap-2"><dt className="text-neutral-500">UPI</dt><dd className="text-right">{b.upiId}</dd></div> : null}
                    <div className="mt-2 border-t border-neutral-100 pt-2">
                      <div className="flex justify-between gap-2"><dt className="text-neutral-500">Opening balance</dt><dd className="text-right tabular-nums">{money(openingBalance)}</dd></div>
                      <div className="flex justify-between gap-2"><dt className="text-neutral-500">Money in</dt><dd className="text-right tabular-nums text-emerald-600">+{money(moneyIn)}</dd></div>
                      <div className="flex justify-between gap-2"><dt className="text-neutral-500">Money out</dt><dd className="text-right tabular-nums text-red-600">−{money(moneyOut)}</dd></div>
                      <div className="mt-1 flex justify-between gap-2 border-t border-neutral-100 pt-1"><dt className="font-semibold text-ink">Current balance</dt><dd className={`text-right font-bold tabular-nums ${bankBal < 0 ? 'text-red-600' : 'text-ink'}`}>{money(bankBal)}</dd></div>
                    </div>
                    {b.notes ? <div className="mt-2 text-xs text-neutral-500">{b.notes}</div> : null}
                  </dl>
                </div>
              ))}
            </div>
          )}
          {transfers.length > 0 ? (
            <div className="mt-5">
              <h3 className="mb-2 text-sm font-semibold text-ink">Transfers between accounts</h3>
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Date</th><th>From</th><th>To</th><th>Txn ID</th><th>Notes</th><th className="text-right">Amount</th>{canWrite ? <th className="text-right">Actions</th> : null}</tr></thead>
                  <tbody>
                    {transfers.map((t) => (
                      <tr key={t.id}>
                        <td className="text-xs">{new Date(t.transferredOn).toLocaleDateString('en-IN')}</td>
                        <td>{t.fromBankAccountName}</td>
                        <td>{t.toBankAccountName}</td>
                        <td className="text-xs font-mono">{t.transactionId ?? '—'}</td>
                        <td className="text-xs text-neutral-600">{t.notes ?? '—'}</td>
                        <td className="text-right tabular-nums">{money(t.amount)}</td>
                        {canWrite ? <td className="text-right"><Button size="icon" variant="ghost" onClick={() => remove(`/api/bank-transfers/${t.id}`, 'Transfer removed.')} disabled={busy} aria-label="Remove transfer"><Trash2 className="text-red-600 h-4 w-4" /></Button></td> : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Supplier payables, COD settlements, recurring expenses and statement check */}
      <AccountsExtras
        bankAccounts={bankAccounts.map((b) => ({ id: b.id, bankName: b.bankName, accountNumber: b.accountNumber }))}
        purchases={purchases.map((p) => ({ id: p.id, purchaseNumber: p.purchaseNumber, purchaseDate: p.purchaseDate, totalAmount: p.totalAmount, supplierName: p.supplierName, paidAmount: p.paidAmount })) as ExtraPurchase[]}
        cod={initial.cod}
        recurring={initial.recurring}
        canWrite={canWrite}
      />

      {/* Sales money: order income, courier fees and refunds */}
      <Card className="mb-6">
        <CardContent className="p-5">
          <div className="mb-3 flex items-center gap-2"><Wallet className="h-4 w-4" /><h2 className="text-sm font-semibold text-ink">Sales money</h2></div>
          <p className="mb-3 text-xs text-neutral-500">Money from orders: order income received, courier fees paid and refunds paid. Record these on the order in the Orders page.</p>
          <div className="mb-4 flex flex-wrap gap-3">
            <div className="rounded-lg border border-neutral-200 px-3 py-2"><p className="text-xs text-neutral-500">Order income</p><p className="font-semibold tabular-nums text-emerald-600">{money(salesTotals.income)}</p></div>
            <div className="rounded-lg border border-neutral-200 px-3 py-2"><p className="text-xs text-neutral-500">Courier fees</p><p className="font-semibold tabular-nums text-red-600">−{money(salesTotals.courierFees)}</p></div>
            <div className="rounded-lg border border-neutral-200 px-3 py-2"><p className="text-xs text-neutral-500">Refunds</p><p className="font-semibold tabular-nums text-red-600">−{money(salesTotals.refunds)}</p></div>
            <div className="rounded-lg border border-neutral-200 px-3 py-2"><p className="text-xs text-neutral-500">Net from sales</p><p className={`font-semibold tabular-nums ${salesTotals.net < 0 ? 'text-red-600' : 'text-ink'}`}>{money(salesTotals.net)}</p></div>
          </div>
          {sales.length === 0 ? <EmptyState icon={Wallet} title="No sales money recorded" description="Open an order and record its income, courier fee or refund." /> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Date</th><th>Order</th><th>Type</th><th>Txn ID</th><th>Bank</th><th>Notes</th><th className="text-right">Amount</th>{canWrite ? <th className="text-right">Actions</th> : null}</tr></thead>
                <tbody>
                  {sales.map((s) => {
                    const isIncome = s.kind === 'INCOME';
                    return (
                      <tr key={s.id}>
                        <td className="text-xs">{new Date(s.occurredOn).toLocaleDateString('en-IN')}</td>
                        <td><p className="font-mono text-xs font-semibold">{s.orderNumber}</p><p className="text-xs text-neutral-500">{s.customerName}</p></td>
                        <td><Badge variant={isIncome ? 'muted' : 'warning'}>{SALES_MONEY_LABEL[s.kind] ?? s.kind}</Badge></td>
                        <td className="text-xs font-mono">{s.transactionId ?? '—'}</td>
                        <td className="text-xs">{s.bankAccountName ?? '—'}</td>
                        <td className="text-xs text-neutral-600">{s.notes ?? '—'}</td>
                        <td className={`text-right tabular-nums ${isIncome ? 'text-emerald-600' : 'text-red-600'}`}>{isIncome ? '+' : '−'}{money(s.amount)}</td>
                        {canWrite ? <td className="text-right"><Button size="icon" variant="ghost" onClick={() => remove(`/api/order-money/${s.id}`, 'Sales money entry removed.')} disabled={busy} aria-label="Remove sales money entry"><Trash2 className="text-red-600 h-4 w-4" /></Button></td> : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Partners */}
      <Card className="mb-6">
        <CardContent className="p-5">
          <div className="mb-3 flex items-center gap-2"><Building2 className="h-4 w-4" /><h2 className="text-sm font-semibold text-ink">Partners</h2></div>
          {partners.length === 0 ? <EmptyState icon={Building2} title="No partners" description="Add the friends who invest in the business." /> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Name</th><th>Phone</th><th>Email</th><th className="text-right">Net capital</th><th>Notes</th>{canWrite ? <th className="text-right">Actions</th> : null}</tr></thead>
                <tbody>
                  {partners.map((p) => (
                    <tr key={p.id}>
                      <td className="font-semibold">{p.name}{!p.isActive ? <Badge variant="muted" className="ml-2">Inactive</Badge> : null}</td>
                      <td>{p.phone ?? '—'}</td>
                      <td>{p.email ?? '—'}</td>
                      <td className="text-right tabular-nums">{money(ledgerByName.get(p.name)?.netCapital ?? 0)}</td>
                      <td className="text-xs text-neutral-600">{p.notes ?? '—'}</td>
                      {canWrite ? <td className="text-right">
                        <Button size="icon" variant="ghost" onClick={() => { setEditingPartner(p); setPartnerOpen(true); }} aria-label="Edit partner"><Pencil className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" onClick={() => remove(`/api/partners/${p.id}`, 'Partner removed.')} disabled={busy} aria-label="Remove partner"><Trash2 className="text-red-600 h-4 w-4" /></Button>
                      </td> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Expenses */}
      <h2 className="mb-2 text-lg font-semibold text-ink">Expenses</h2>
      <div className="mb-3 grid grid-cols-2 items-end gap-2 sm:flex sm:flex-wrap">
        <div className="w-full sm:w-40"><label className="text-xs text-neutral-500">Category</label><Select value={expCategory} onChange={(e) => setExpCategory(e.target.value)}><option value="">All</option>{CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</Select></div>
        <div className="w-full sm:w-40"><label className="text-xs text-neutral-500">Paid by</label><Select value={expPaidBy} onChange={(e) => setExpPaidBy(e.target.value)}><option value="">All</option>{paidByOptions.map((p) => <option key={p} value={p}>{p}</option>)}</Select></div>
        <div className="w-full sm:w-44"><label className="text-xs text-neutral-500">Bank account</label><Select value={expBank} onChange={(e) => setExpBank(e.target.value)}><option value="">All</option><option value="none">Cash / not linked</option>{bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName}</option>)}</Select></div>
        <div className="w-full sm:w-36"><label className="text-xs text-neutral-500">From</label><Input type="date" value={expFrom} onChange={(e) => setExpFrom(e.target.value)} /></div>
        <div className="w-full sm:w-36"><label className="text-xs text-neutral-500">To</label><Input type="date" value={expTo} onChange={(e) => setExpTo(e.target.value)} /></div>
        <div className="col-span-2 min-w-0 sm:min-w-[200px] sm:flex-1"><label className="text-xs text-neutral-500">Search</label><div className="relative"><Search className="absolute left-2 top-2.5 h-4 w-4 text-neutral-400" /><Input className="pl-8" value={expQ} onChange={(e) => setExpQ(e.target.value)} placeholder="description, notes, txn id, purchase" /></div></div>
        {(expCategory || expPaidBy || expBank || expFrom || expTo || expQ) ? <Button variant="ghost" size="sm" onClick={() => { setExpCategory(''); setExpPaidBy(''); setExpBank(''); setExpFrom(''); setExpTo(''); setExpQ(''); }}><X className="h-4 w-4" /> Clear</Button> : null}
        <Button variant="secondary" size="sm" onClick={exportExpenses}><Download className="h-4 w-4" /> Export CSV</Button>
      </div>
      <div className="table-wrap mb-3">
        {filteredExp.length === 0 ? <EmptyState icon={Wallet} title="No expenses recorded" description="Record stock, furniture and office purchases." /> : (
          <table className="data-table">
            <thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Txn ID</th><th>Paid by</th><th>Bank</th><th className="text-right">Amount</th>{canWrite ? <th className="text-right">Actions</th> : null}</tr></thead>
            <tbody>
              {filteredExp.map((e) => (
                <tr key={e.id}>
                  <td className="text-xs">{new Date(e.spentOn).toLocaleDateString('en-IN')}</td>
                  <td><Badge variant="muted">{CATEGORY_LABEL[e.category] ?? e.category}</Badge></td>
                  <td>
                    {e.description}
                    {e.notes ? <span className="block text-xs text-neutral-500">{e.notes}</span> : null}
                    {e.purchaseNumber ? <span className="mt-0.5 block text-xs text-neutral-600">Linked purchase <span className="font-mono font-semibold">{e.purchaseNumber}</span>{e.purchaseSupplier ? ` · ${e.purchaseSupplier}` : ''}</span> : null}
                    {e.manufacturerName ? <span className="mt-0.5 block text-xs text-neutral-600">Manufacturer <span className="font-semibold">{e.manufacturerName}</span></span> : null}
                    {e.receiptUrl ? <a href={e.receiptUrl} target="_blank" rel="noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-ink underline underline-offset-2"><FileText className="h-3.5 w-3.5" />View bill{e.receiptName ? ` (${e.receiptName})` : ''}<ExternalLink className="h-3 w-3" /></a> : null}
                  </td>
                  <td className="text-xs font-mono">{e.transactionId ?? '—'}</td>
                  <td>{e.paidBy ?? '—'}</td>
                  <td className="text-xs">{e.bankAccountName ?? '—'}</td>
                  <td className="text-right tabular-nums">{money(e.amount)}</td>
                  {canWrite ? <td className="text-right">
                    <Button size="icon" variant="ghost" onClick={() => { setEditingExp(e); setExpOpen(true); }} aria-label="Edit expense"><Pencil className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" onClick={() => remove(`/api/expenses/${e.id}`, 'Expense removed.')} disabled={busy} aria-label="Remove expense"><Trash2 className="text-red-600 h-4 w-4" /></Button>
                  </td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="mb-6 text-xs text-neutral-500">Showing {filteredExp.length} of {expenses.length} expenses · Total {money(filteredExp.reduce((s, e) => s + e.amount, 0))}</div>

      {/* Partner ledger entries */}
      <h2 className="mb-2 text-lg font-semibold text-ink">Partner ledger entries</h2>
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <div className="w-44"><label className="text-xs text-neutral-500">Type</label><Select value={invKind} onChange={(e) => setInvKind(e.target.value)}><option value="">All</option>{LEDGER_KINDS.map((k) => <option key={k} value={k}>{LEDGER_KIND_LABEL[k]}</option>)}</Select></div>
        <div className="w-44"><label className="text-xs text-neutral-500">Partner</label><Select value={invPartner} onChange={(e) => setInvPartner(e.target.value)}><option value="">All</option>{ledger.map((r) => <option key={r.partnerName} value={r.partnerName}>{r.partnerName}</option>)}</Select></div>
        <div className="w-36"><label className="text-xs text-neutral-500">From</label><Input type="date" value={invFrom} onChange={(e) => setInvFrom(e.target.value)} /></div>
        <div className="w-36"><label className="text-xs text-neutral-500">To</label><Input type="date" value={invTo} onChange={(e) => setInvTo(e.target.value)} /></div>
        <div className="min-w-[200px] flex-1"><label className="text-xs text-neutral-500">Search</label><div className="relative"><Search className="absolute left-2 top-2.5 h-4 w-4 text-neutral-400" /><Input className="pl-8" value={invQ} onChange={(e) => setInvQ(e.target.value)} placeholder="partner, notes, txn id" /></div></div>
        {(invKind || invPartner || invFrom || invTo || invQ) ? <Button variant="ghost" size="sm" onClick={() => { setInvKind(''); setInvPartner(''); setInvFrom(''); setInvTo(''); setInvQ(''); }}><X className="h-4 w-4" /> Clear</Button> : null}
      </div>
      <div className="table-wrap">
        {filteredInv.length === 0 ? <EmptyState icon={HandCoins} title="No ledger entries recorded" description="Record money put in by partners, capital returned, or profit share paid." /> : (
          <table className="data-table">
            <thead><tr><th>Date</th><th>Partner</th><th>Type</th><th>Txn ID</th><th>Bank</th><th>Notes</th><th className="text-right">Amount</th>{canWrite ? <th className="text-right">Actions</th> : null}</tr></thead>
            <tbody>
              {filteredInv.map((i) => {
                const outflow = i.kind !== 'INVESTMENT';
                return (
                  <tr key={i.id}>
                    <td className="text-xs">{new Date(i.investedOn).toLocaleDateString('en-IN')}</td>
                    <td className="font-semibold">{i.partnerName}</td>
                    <td><Badge variant={outflow ? 'warning' : 'muted'}>{LEDGER_KIND_LABEL[i.kind] ?? i.kind}</Badge></td>
                    <td className="text-xs font-mono">{i.transactionId ?? '—'}</td>
                    <td className="text-xs">{i.bankAccountName ?? '—'}</td>
                    <td className="text-xs text-neutral-600">{i.notes ?? '—'}</td>
                    <td className={`text-right tabular-nums ${outflow ? 'text-red-600' : ''}`}>{outflow ? '−' : ''}{money(i.amount)}</td>
                    {canWrite ? <td className="text-right">
                      <Button size="icon" variant="ghost" onClick={() => { setEditingInv(i); setInvOpen(true); }} aria-label="Edit ledger entry"><Pencil className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" onClick={() => remove(`/api/investments/${i.id}`, 'Ledger entry removed.')} disabled={busy} aria-label="Remove ledger entry"><Trash2 className="text-red-600 h-4 w-4" /></Button>
                    </td> : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <div className="mt-2 text-xs text-neutral-500">Showing {filteredInv.length} of {investments.length} ledger entries · Total {money(filteredInv.reduce((s, i) => s + i.amount, 0))}</div>

      {/* Expense by category summary */}
      <Card className="mt-6">
        <CardContent className="p-5">
          <h2 className="mb-3 text-sm font-semibold text-ink">Expenses by category</h2>
          <div className="flex flex-wrap gap-3">
            {expByCategory.map(({ c, total }) => (
              <div key={c} className="rounded-lg border border-neutral-200 px-3 py-2">
                <p className="text-xs text-neutral-500">{CATEGORY_LABEL[c]}</p>
                <p className="font-semibold tabular-nums">{money(total)}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {invOpen ? <InvestmentDialog partners={partners} bankAccounts={bankAccounts} initial={editingInv} onClose={() => { setInvOpen(false); setEditingInv(null); }} onSaved={() => { setInvOpen(false); setEditingInv(null); router.refresh(); }} /> : null}
      {expOpen ? <ExpenseDialog bankAccounts={bankAccounts} purchases={purchases} initial={editingExp} onClose={() => { setExpOpen(false); setEditingExp(null); }} onSaved={() => { setExpOpen(false); setEditingExp(null); router.refresh(); }} /> : null}
      {partnerOpen ? <PartnerDialog initial={editingPartner} onClose={() => { setPartnerOpen(false); setEditingPartner(null); }} onSaved={() => { setPartnerOpen(false); setEditingPartner(null); router.refresh(); }} /> : null}
      {bankOpen ? <BankDialog initial={editingBank} onClose={() => { setBankOpen(false); setEditingBank(null); }} onSaved={() => { setBankOpen(false); setEditingBank(null); router.refresh(); }} /> : null}
      {transferOpen ? <TransferDialog bankAccounts={bankAccounts} onClose={() => setTransferOpen(false)} onSaved={() => { setTransferOpen(false); router.refresh(); }} /> : null}
    </div>
  );
}

function InvestmentDialog({ partners, bankAccounts, initial, onClose, onSaved }: { partners: PartnerRow[]; bankAccounts: BankAccountRow[]; initial: InvestmentRow | null; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [partnerId, setPartnerId] = React.useState(initial?.partnerId ?? (partners[0]?.id ?? ''));
  const [partnerName, setPartnerName] = React.useState(initial?.partnerName ?? (partners[0]?.name ?? ''));
  const [kind, setKind] = React.useState(initial?.kind ?? 'INVESTMENT');
  const [amount, setAmount] = React.useState(initial ? String(initial.amount) : '');
  const [transactionId, setTransactionId] = React.useState(initial?.transactionId ?? '');
  const [bankAccountId, setBankAccountId] = React.useState(initial?.bankAccountId ?? '');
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

function ExpenseDialog({ bankAccounts, purchases, initial, onClose, onSaved }: { bankAccounts: BankAccountRow[]; purchases: PurchaseOption[]; initial: ExpenseRow | null; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [category, setCategory] = React.useState<string>(initial?.category ?? 'STOCK');
  const [description, setDescription] = React.useState(initial?.description ?? '');
  const [amount, setAmount] = React.useState(initial ? String(initial.amount) : '');
  const [transactionId, setTransactionId] = React.useState(initial?.transactionId ?? '');
  const [bankAccountId, setBankAccountId] = React.useState(initial?.bankAccountId ?? '');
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

function PartnerDialog({ initial, onClose, onSaved }: { initial: PartnerRow | null; onClose: () => void; onSaved: () => void }) {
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

function BankDialog({ initial, onClose, onSaved }: { initial: BankAccountRow | null; onClose: () => void; onSaved: () => void }) {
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

function TransferDialog({ bankAccounts, onClose, onSaved }: { bankAccounts: BankAccountRow[]; onClose: () => void; onSaved: () => void }) {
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
