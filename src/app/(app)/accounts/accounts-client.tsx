'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeftRight, Building2, Download, ExternalLink, FileText, HandCoins, Landmark, Pencil, Plus, Search, Trash2, Wallet, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input, Select } from '@/components/ui/form';
import { EmptyState, PageHeader } from '@/components/ui/feedback';
import { navTabClass } from '@/components/ui/section-nav';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { toCsv } from '@/lib/tabular';
import { useSortable } from '@/lib/use-sortable';
import { useSortHeader, useFilterHeader } from '@/components/ui/table-sort';
import { LEDGER_KINDS, LEDGER_KIND_LABEL, EXPENSE_CATEGORIES, SALES_MONEY_LABEL, bankAccountBalance, partnerLedger, salesMoneySummary } from '@/lib/account-math';
import type { ExtraCod, ExtraPurchase, ExtraRecurring } from './accounts-extras';
import type { InvestmentRow, ExpenseRow, PartnerRow, BankAccountRow, BankTransferRow, PurchaseOption, SalesMoneyRow } from './accounts-dialogs';

const AccountsExtras = dynamic(() => import('./accounts-extras').then((m) => m.AccountsExtras), {
  loading: () => <div className="h-48 animate-pulse rounded-2xl border border-neutral-200 bg-white" />,
});

const dialogLoading = () => null;
const InvestmentDialog = dynamic(() => import('./accounts-dialogs').then((m) => m.InvestmentDialog), { ssr: false, loading: dialogLoading });
const ExpenseDialog = dynamic(() => import('./accounts-dialogs').then((m) => m.ExpenseDialog), { ssr: false, loading: dialogLoading });
const PartnerDialog = dynamic(() => import('./accounts-dialogs').then((m) => m.PartnerDialog), { ssr: false, loading: dialogLoading });
const BankDialog = dynamic(() => import('./accounts-dialogs').then((m) => m.BankDialog), { ssr: false, loading: dialogLoading });
const TransferDialog = dynamic(() => import('./accounts-dialogs').then((m) => m.TransferDialog), { ssr: false, loading: dialogLoading });

const CATEGORIES = EXPENSE_CATEGORIES;
const CATEGORY_LABEL: Record<string, string> = { STOCK: 'Stock', FURNITURE: 'Furniture', OFFICE: 'Office items', MANUFACTURING: 'Manufacturing', TRANSPORT: 'Transport', PACKAGING: 'Packaging', BARCODE_SUPPLIES: 'Barcode supplies', OTHER: 'Other' };

type AccountTab = 'overview' | 'expenses' | 'transactions' | 'banks' | 'partners';
const ACCOUNT_TABS: { key: AccountTab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'expenses', label: 'Expenses' },
  { key: 'transactions', label: 'Transactions' },
  { key: 'banks', label: 'Bank accounts' },
  { key: 'partners', label: 'Partners' },
];
const isAccountTab = (value: string | null): value is AccountTab => ACCOUNT_TABS.some((t) => t.key === value);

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
  const [tab, setTab] = React.useState<AccountTab>(() => { const t = searchParams.get('tab'); return isAccountTab(t) ? t : 'overview'; });

  React.useEffect(() => {
    const onPop = () => {
      const t = new URLSearchParams(window.location.search).get('tab');
      setTab(isAccountTab(t) ? t : 'overview');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const [busy, setBusy] = React.useState(false);
  const [colFilters, setColFilters] = React.useState<Record<string, string>>({});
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
    const pairs: [string, string][] = [['tab', tab], ['ik', invKind], ['ip', invPartner], ['if', invFrom], ['it', invTo], ['iq', invQ], ['ec', expCategory], ['ep', expPaidBy], ['eb', expBank], ['ef', expFrom], ['et', expTo], ['eq', expQ]];
    for (const [k, v] of pairs) if (v) params.set(k, v);
    const qs = params.toString();
    window.history.replaceState(null, '', `/accounts${qs ? `?${qs}` : ''}`);
  }, [tab, invKind, invPartner, invFrom, invTo, invQ, expCategory, expPaidBy, expBank, expFrom, expTo, expQ]);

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

  const { sortKey: expSortKey, sortDir: expSortDir, toggle: expToggle, sorted: sortedExp } = useSortable(filteredExp, 'spentOn', 'desc');
  const { sortKey: invSortKey, sortDir: invSortDir, toggle: invToggle, sorted: sortedInv } = useSortable(filteredInv, 'investedOn', 'desc');
  const { sortKey: trSortKey, sortDir: trSortDir, toggle: trToggle, sorted: sortedTransfers } = useSortable(transfers, 'transferredOn', 'desc');
  const { sortKey: salSortKey, sortDir: salSortDir, toggle: salToggle, sorted: sortedSales } = useSortable(sales, 'occurredOn', 'desc');
  const { sortKey: parSortKey, sortDir: parSortDir, toggle: parToggle, sorted: sortedPartners } = useSortable(partners, 'name', 'asc');
  const gf = (k: string) => (colFilters[k] ?? '').trim().toLowerCase();
  const displayExp = sortedExp.filter((e) => {
    if (gf('expDate') && !new Date(e.spentOn).toLocaleDateString('en-IN').toLowerCase().includes(gf('expDate'))) return false;
    if (gf('expCat') && !String(e.category).toLowerCase().includes(gf('expCat'))) return false;
    if (gf('expDesc') && !`${e.description} ${e.notes ?? ''}`.toLowerCase().includes(gf('expDesc'))) return false;
    if (gf('expTxn') && !String(e.transactionId ?? '').toLowerCase().includes(gf('expTxn'))) return false;
    if (gf('expPaid') && !String(e.paidBy ?? '').toLowerCase().includes(gf('expPaid'))) return false;
    if (gf('expBank') && !String(e.bankAccountName ?? '').toLowerCase().includes(gf('expBank'))) return false;
    if (gf('expAmt') && !String(e.amount).includes(gf('expAmt'))) return false;
    return true;
  });
  const displayInv = sortedInv.filter((i) => {
    if (gf('invDate') && !new Date(i.investedOn).toLocaleDateString('en-IN').toLowerCase().includes(gf('invDate'))) return false;
    if (gf('invPartner') && !i.partnerName.toLowerCase().includes(gf('invPartner'))) return false;
    if (gf('invType') && !i.kind.toLowerCase().includes(gf('invType'))) return false;
    if (gf('invTxn') && !String(i.transactionId ?? '').toLowerCase().includes(gf('invTxn'))) return false;
    if (gf('invBank') && !String(i.bankAccountName ?? '').toLowerCase().includes(gf('invBank'))) return false;
    if (gf('invAmt') && !String(i.amount).includes(gf('invAmt'))) return false;
    return true;
  });
  const displayTransfers = sortedTransfers.filter((t) => {
    if (gf('trDate') && !new Date(t.transferredOn).toLocaleDateString('en-IN').toLowerCase().includes(gf('trDate'))) return false;
    if (gf('trFrom') && !t.fromBankAccountName.toLowerCase().includes(gf('trFrom'))) return false;
    if (gf('trTo') && !t.toBankAccountName.toLowerCase().includes(gf('trTo'))) return false;
    if (gf('trTxn') && !String(t.transactionId ?? '').toLowerCase().includes(gf('trTxn'))) return false;
    if (gf('trNotes') && !String(t.notes ?? '').toLowerCase().includes(gf('trNotes'))) return false;
    if (gf('trAmt') && !String(t.amount).includes(gf('trAmt'))) return false;
    return true;
  });
  const displaySales = sortedSales.filter((s) => {
    if (gf('salDate') && !new Date(s.occurredOn).toLocaleDateString('en-IN').toLowerCase().includes(gf('salDate'))) return false;
    if (gf('salOrder') && !`${s.orderNumber} ${s.customerName}`.toLowerCase().includes(gf('salOrder'))) return false;
    if (gf('salType') && !s.kind.toLowerCase().includes(gf('salType'))) return false;
    if (gf('salTxn') && !String(s.transactionId ?? '').toLowerCase().includes(gf('salTxn'))) return false;
    if (gf('salBank') && !String(s.bankAccountName ?? '').toLowerCase().includes(gf('salBank'))) return false;
    if (gf('salAmt') && !String(s.amount).includes(gf('salAmt'))) return false;
    return true;
  });
  const displayPartners = sortedPartners.filter((p) => {
    if (gf('parName') && !p.name.toLowerCase().includes(gf('parName'))) return false;
    if (gf('parPhone') && !String(p.phone ?? '').toLowerCase().includes(gf('parPhone'))) return false;
    if (gf('parEmail') && !String(p.email ?? '').toLowerCase().includes(gf('parEmail'))) return false;
    return true;
  });
  const totalInvested = investments.filter((i) => i.kind === 'INVESTMENT').reduce((s, i) => s + i.amount, 0);
  const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
  const balance = totalInvested - totalExpenses;
  const salesTotals = React.useMemo(() => salesMoneySummary(sales), [sales]);
  const netProfit = salesTotals.net - totalExpenses;

  const ledger = React.useMemo(() => partnerLedger(investments), [investments]);
  const { sortKey: ledSortKey, sortDir: ledSortDir, toggle: ledToggle, sorted: sortedLedger } = useSortable(ledger, 'partnerName', 'asc');
  const displayLedger = sortedLedger.filter((r) => {
    if (gf('ledPartner') && !r.partnerName.toLowerCase().includes(gf('ledPartner'))) return false;
    return true;
  });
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

  const SortThExp = useSortHeader(expSortKey, expSortDir, expToggle);
  const SortThInv = useSortHeader(invSortKey, invSortDir, invToggle);
  const SortThTr = useSortHeader(trSortKey, trSortDir, trToggle);
  const SortThSal = useSortHeader(salSortKey, salSortDir, salToggle);
  const SortThPar = useSortHeader(parSortKey, parSortDir, parToggle);
  const SortThLed = useSortHeader(ledSortKey, ledSortDir, ledToggle);

  const FilterTh = useFilterHeader(colFilters, setColFilters);

  async function remove(url: string, message: string) {
    setBusy(true);
    try { await apiFetch(url, { method: 'DELETE' }); toast(message, 'success'); router.refresh(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Could not remove.', 'error'); } finally { setBusy(false); }
  }

  return (
    <div>
      <PageHeader title="Accounts" description="Partner ledger, business expenses, bank balances, partners and bank accounts." actions={canWrite ? (
        <div className="flex flex-wrap gap-2">
          {tab === 'overview' || tab === 'expenses' ? <Button onClick={() => { setEditingExp(null); setExpOpen(true); }}><Plus /> Add expense</Button> : null}
          {tab === 'transactions' ? <Button onClick={() => { setEditingInv(null); setInvOpen(true); }}><Plus /> Add ledger entry</Button> : null}
          {tab === 'banks' ? (<><Button onClick={() => { setEditingBank(null); setBankOpen(true); }}><Plus /> Add bank account</Button>{bankAccounts.length >= 2 ? <Button variant="secondary" onClick={() => setTransferOpen(true)}><ArrowLeftRight /> Transfer between accounts</Button> : null}</>) : null}
          {tab === 'partners' ? <Button onClick={() => { setEditingPartner(null); setPartnerOpen(true); }}><Plus /> Add partner</Button> : null}
        </div>
      ) : null} />

      <div className="mb-6 flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Accounts sections">
        {ACCOUNT_TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)} className={navTabClass(tab === t.key)}>{t.label}</button>
        ))}
      </div>

      {tab === 'overview' ? (
      <>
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
                <thead>
                  <tr><SortThLed k="partnerName" label="Partner" /><SortThLed k="invested" label="Invested" className="text-right" /><SortThLed k="returned" label="Capital returned" className="text-right" /><SortThLed k="profitShare" label="Profit share paid" className="text-right" /><SortThLed k="netCapital" label="Net capital held" className="text-right" /></tr>
                  <tr><FilterTh k="ledPartner" placeholder="Partner" /><th></th><th></th><th></th><th></th></tr>
                </thead>
                <tbody>
                  {displayLedger.map((r) => (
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
      </>
      ) : null}

      {tab === 'banks' ? (
      <>
      {/* Bank accounts */}
      <Card className="mb-6">
        <CardContent className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2"><Landmark className="h-4 w-4" /><h2 className="text-sm font-semibold text-ink">Bank accounts</h2></div>
            <p className="text-xs text-neutral-500">Opening balance plus money in, minus money out.</p>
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
                  <thead>
                    <tr><SortThTr k="transferredOn" label="Date" /><SortThTr k="fromBankAccountName" label="From" /><SortThTr k="toBankAccountName" label="To" /><SortThTr k="transactionId" label="Txn ID" /><th>Notes</th><SortThTr k="amount" label="Amount" className="text-right" />{canWrite ? <th className="text-right">Actions</th> : null}</tr>
                    <tr><FilterTh k="trDate" placeholder="Date" /><FilterTh k="trFrom" placeholder="From" /><FilterTh k="trTo" placeholder="To" /><FilterTh k="trTxn" placeholder="Txn" /><FilterTh k="trNotes" placeholder="Notes" /><FilterTh k="trAmt" placeholder="Amount" />{canWrite ? <th></th> : null}</tr>
                  </thead>
                  <tbody>
                    {displayTransfers.map((t) => (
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

      </>
      ) : null}

      {tab === 'transactions' ? (
      <>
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
                <thead>
                <tr><SortThSal k="occurredOn" label="Date" /><SortThSal k="orderNumber" label="Order" /><SortThSal k="kind" label="Type" /><SortThSal k="transactionId" label="Txn ID" /><SortThSal k="bankAccountName" label="Bank" /><th>Notes</th><SortThSal k="amount" label="Amount" className="text-right" />{canWrite ? <th className="text-right">Actions</th> : null}</tr>
                <tr><FilterTh k="salDate" placeholder="Date" /><FilterTh k="salOrder" placeholder="Order" /><FilterTh k="salType" placeholder="Type" /><FilterTh k="salTxn" placeholder="Txn" /><FilterTh k="salBank" placeholder="Bank" /><th></th><FilterTh k="salAmt" placeholder="Amount" />{canWrite ? <th></th> : null}</tr>
              </thead>
                <tbody>
                  {displaySales.map((s) => {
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

      </>
      ) : null}

      {tab === 'partners' ? (
      <Card className="mb-6">
        <CardContent className="p-5">
          <div className="mb-3 flex items-center gap-2"><Building2 className="h-4 w-4" /><h2 className="text-sm font-semibold text-ink">Partners</h2></div>
          {partners.length === 0 ? <EmptyState icon={Building2} title="No partners" description="Add the friends who invest in the business." /> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                <tr><SortThPar k="name" label="Name" /><th>Phone</th><th>Email</th><SortThPar k="name" label="Net capital" className="text-right" /><th>Notes</th>{canWrite ? <th className="text-right">Actions</th> : null}</tr>
                <tr><FilterTh k="parName" placeholder="Name" /><FilterTh k="parPhone" placeholder="Phone" /><FilterTh k="parEmail" placeholder="Email" /><th></th><th></th>{canWrite ? <th></th> : null}</tr>
              </thead>
                <tbody>
                  {displayPartners.map((p) => (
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

      ) : null}

      {tab === 'expenses' ? (
      <>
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
            <thead>
              <tr><SortThExp k="spentOn" label="Date" /><SortThExp k="category" label="Category" /><SortThExp k="description" label="Description" /><SortThExp k="transactionId" label="Txn ID" /><SortThExp k="paidBy" label="Paid by" /><SortThExp k="bankAccountName" label="Bank" /><SortThExp k="amount" label="Amount" className="text-right" />{canWrite ? <th className="text-right">Actions</th> : null}</tr>
              <tr><FilterTh k="expDate" placeholder="Date" /><FilterTh k="expCat" placeholder="Category" /><FilterTh k="expDesc" placeholder="Description" /><FilterTh k="expTxn" placeholder="Txn" /><FilterTh k="expPaid" placeholder="Paid by" /><FilterTh k="expBank" placeholder="Bank" /><FilterTh k="expAmt" placeholder="Amount" />{canWrite ? <th></th> : null}</tr>
            </thead>
            <tbody>
              {displayExp.map((e) => (
                <tr key={e.id}>
                  <td className="text-xs">{new Date(e.spentOn).toLocaleDateString('en-IN')}</td>
                  <td><Badge variant="muted">{CATEGORY_LABEL[e.category] ?? e.category}</Badge></td>
                  <td>
                    {e.description}
                    {e.notes ? <span className="block text-xs text-neutral-500">{e.notes}</span> : null}
                    {e.purchaseNumber ? <span className="mt-0.5 block text-xs text-neutral-600">Linked purchase <span className="font-mono font-semibold">{e.purchaseNumber}</span>{e.purchaseSupplier ? ` · ${e.purchaseSupplier}` : ''}</span> : null}
                    {e.manufacturerName ? <span className="mt-0.5 block text-xs text-neutral-600">Manufacturer <Link href={`/manufacturers?search=${encodeURIComponent(e.manufacturerName)}`} className="font-semibold hover:underline">{e.manufacturerName}</Link></span> : null}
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
      </>
      ) : null}

      {tab === 'transactions' ? (
      <>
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
            <thead>
              <tr><SortThInv k="investedOn" label="Date" /><SortThInv k="partnerName" label="Partner" /><SortThInv k="kind" label="Type" /><SortThInv k="transactionId" label="Txn ID" /><SortThInv k="bankAccountName" label="Bank" /><th>Notes</th><SortThInv k="amount" label="Amount" className="text-right" />{canWrite ? <th className="text-right">Actions</th> : null}</tr>
              <tr><FilterTh k="invDate" placeholder="Date" /><FilterTh k="invPartner" placeholder="Partner" /><FilterTh k="invType" placeholder="Type" /><FilterTh k="invTxn" placeholder="Txn" /><FilterTh k="invBank" placeholder="Bank" /><th></th><FilterTh k="invAmt" placeholder="Amount" />{canWrite ? <th></th> : null}</tr>
            </thead>
            <tbody>
              {displayInv.map((i) => {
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
      </>
      ) : null}

      {tab === 'overview' ? (
      <>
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
      </>
      ) : null}

      {invOpen ? <InvestmentDialog partners={partners} bankAccounts={bankAccounts} initial={editingInv} onClose={() => { setInvOpen(false); setEditingInv(null); }} onSaved={() => { setInvOpen(false); setEditingInv(null); router.refresh(); }} /> : null}
      {expOpen ? <ExpenseDialog bankAccounts={bankAccounts} purchases={purchases} initial={editingExp} onClose={() => { setExpOpen(false); setEditingExp(null); }} onSaved={() => { setExpOpen(false); setEditingExp(null); router.refresh(); }} /> : null}
      {partnerOpen ? <PartnerDialog initial={editingPartner} onClose={() => { setPartnerOpen(false); setEditingPartner(null); }} onSaved={() => { setPartnerOpen(false); setEditingPartner(null); router.refresh(); }} /> : null}
      {bankOpen ? <BankDialog initial={editingBank} onClose={() => { setBankOpen(false); setEditingBank(null); }} onSaved={() => { setBankOpen(false); setEditingBank(null); router.refresh(); }} /> : null}
      {transferOpen ? <TransferDialog bankAccounts={bankAccounts} onClose={() => setTransferOpen(false)} onSaved={() => { setTransferOpen(false); router.refresh(); }} /> : null}
    </div>
  );
}

