'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  Ban, CheckCircle2, CreditCard, Download, FileText, Pencil, Plus, Send, Trash2, X,
} from 'lucide-react';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState, PageHeader } from '@/components/ui/feedback';
import { FilterBar, SearchInput } from '@/components/ui/filters';
import { FinanceNav } from '@/components/ui/finance-nav';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { formatCurrency, formatDate } from '@/lib/utils';

type DisplayState = 'DRAFT' | 'CANCELLED' | 'UNPAID' | 'PARTIAL' | 'PAID' | 'OVERDUE';

const STATE_LABELS: Record<DisplayState, string> = {
  DRAFT: 'Draft',
  CANCELLED: 'Cancelled',
  UNPAID: 'Unpaid',
  PARTIAL: 'Part paid',
  PAID: 'Paid',
  OVERDUE: 'Overdue',
};

const STATE_FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'All states' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'UNPAID', label: 'Unpaid' },
  { value: 'PARTIAL', label: 'Part paid' },
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'PAID', label: 'Paid' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const PAYMENT_METHODS = ['UPI', 'Bank transfer', 'Cash', 'Card', 'Cheque', 'Other'];

interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone: string | null;
  customerGstin: string | null;
  invoiceDate: string;
  dueDate: string;
  status: string;
  state: DisplayState;
  subtotal: number;
  gstAmount: number;
  totalAmount: number;
  paidAmount: number;
  balance: number;
  paymentCount: number;
}

interface InvoiceItemRow {
  id: string;
  description: string;
  hsnCode: string | null;
  quantity: number;
  unitPrice: number;
  gstRate: number;
  taxableAmount: number;
  gstAmount: number;
  lineTotal: number;
}

interface PaymentRow {
  id: string;
  amount: number;
  paidOn: string;
  method: string | null;
  reference: string | null;
  notes: string | null;
  createdBy: { name: string } | null;
}

interface InvoiceDetail {
  id: string;
  invoiceNumber: string;
  customerId: string | null;
  customerName: string;
  customerPhone: string | null;
  customerEmail: string | null;
  customerGstin: string | null;
  billingAddress: string | null;
  invoiceDate: string;
  dueDate: string;
  status: string;
  subtotal: number;
  gstAmount: number;
  totalAmount: number;
  notes: string | null;
  items: InvoiceItemRow[];
  payments: PaymentRow[];
}

interface CustomerOption {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  pincode: string;
}

interface Summary {
  outstanding: number;
  overdue: number;
  paidThisMonth: number;
  draftCount: number;
}

interface FormItem {
  description: string;
  hsnCode: string;
  quantity: string;
  unitPrice: string;
  gstRate: string;
}

function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function lineMath(item: FormItem) {
  const qty = Number(item.quantity) || 0;
  const price = Number(item.unitPrice) || 0;
  const rate = Number(item.gstRate) || 0;
  const taxable = round2(Math.max(0, qty) * Math.max(0, price));
  const gst = round2((taxable * Math.max(0, rate)) / 100);
  return { taxable, gst, total: round2(taxable + gst) };
}

function todayInput() {
  return new Date().toISOString().slice(0, 10);
}

function addDaysInput(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function dateInput(value: string) {
  return new Date(value).toISOString().slice(0, 10);
}

function customerAddress(c: CustomerOption) {
  return [c.addressLine1, c.addressLine2, `${c.city}, ${c.state} - ${c.pincode}`].filter(Boolean).join('\n');
}

function emptyItem(): FormItem {
  return { description: '', hsnCode: '', quantity: '1', unitPrice: '', gstRate: '0' };
}

function paidOf(invoice: { payments: { amount: number }[] }) {
  return round2(invoice.payments.reduce((sum, p) => sum + Number(p.amount), 0));
}

export function InvoicesClient({
  initial,
  initialInvoiceId = '',
}: {
  initial: { items: InvoiceRow[]; summary: Summary; search: string; state: string; total: number; page: number; pageSize: number; totalPages: number };
  initialInvoiceId?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [rows, setRows] = React.useState<InvoiceRow[]>(initial.items);
  const [summary, setSummary] = React.useState<Summary>(initial.summary);
  const [searchInput, setSearchInput] = React.useState(initial.search);
  const [stateFilter, setStateFilter] = React.useState(initial.state);
  const [page, setPage] = React.useState(initial.page);
  const [pageSize, setPageSize] = React.useState(initial.pageSize);
  const [total, setTotal] = React.useState(initial.total);
  const [totalPages, setTotalPages] = React.useState(initial.totalPages);
  const [loading, setLoading] = React.useState(false);
  const [customerSearch, setCustomerSearch] = React.useState('');
  const [customerOptions, setCustomerOptions] = React.useState<{ id: string; name: string; phone: string }[]>([]);

  // Keep the list and filter inputs in sync when the URL changes (for example, browser back).
  React.useEffect(() => {
    setRows(initial.items);
    setSummary(initial.summary);
    setSearchInput(initial.search);
    setStateFilter(initial.state);
    setPage(initial.page);
    setPageSize(initial.pageSize);
    setTotal(initial.total);
    setTotalPages(initial.totalPages);
  }, [initial]);

  const [detail, setDetail] = React.useState<InvoiceDetail | null>(null);
  const [detailBusy, setDetailBusy] = React.useState(false);

  const deepLinkRef = React.useRef(false);
  React.useEffect(() => {
    if (deepLinkRef.current || !initialInvoiceId) return;
    deepLinkRef.current = true;
    void refreshDetail(initialInvoiceId).catch((err) => toast(err instanceof Error ? err.message : 'Could not open the invoice.', 'error'));
    // Open the linked invoice once when the page loads with ?invoice=.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialInvoiceId]);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [formBusy, setFormBusy] = React.useState(false);
  const [formError, setFormError] = React.useState('');
  const [form, setForm] = React.useState({
    customerId: '',
    customerName: '',
    customerPhone: '',
    customerEmail: '',
    customerGstin: '',
    billingAddress: '',
    invoiceDate: todayInput(),
    dueDate: addDaysInput(todayInput(), 15),
    notes: '',
    items: [emptyItem()] as FormItem[],
  });

  const [paymentFor, setPaymentFor] = React.useState<InvoiceDetail | null>(null);
  const [paymentBusy, setPaymentBusy] = React.useState(false);
  const [paymentError, setPaymentError] = React.useState('');
  const [payment, setPayment] = React.useState({
    amount: '',
    paidOn: todayInput(),
    method: 'UPI',
    reference: '',
    notes: '',
  });

  const queryString = React.useCallback((search: string, state: string, nextPage = page, nextPageSize = pageSize) => {
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (state) params.set('state', state);
    params.set('page', String(nextPage));
    params.set('pageSize', String(nextPageSize));
    return `?${params.toString()}`;
  }, [page, pageSize]);

  async function load(search = searchInput, state = stateFilter, nextPage = page, nextPageSize = pageSize) {
    setLoading(true);
    try {
      const data = await apiFetch<{ items: InvoiceRow[]; summary: Summary; total: number; page: number; pageSize: number; totalPages: number }>(`/api/invoices${queryString(search, state, nextPage, nextPageSize)}`);
      setRows(data.items);
      setSummary(data.summary);
      setTotal(data.total);
      setPage(data.page);
      setPageSize(data.pageSize);
      setTotalPages(data.totalPages);
      router.replace(`/invoices${queryString(search, state, data.page, data.pageSize)}`, { scroll: false });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not load invoices.', 'error');
    } finally {
      setLoading(false);
    }
  }

  React.useEffect(() => {
    if (!formOpen) return;
    const timer = setTimeout(async () => {
      try {
        const data = await apiFetch<{ items: { id: string; name: string; phone: string }[] }>(`/api/customers?search=${encodeURIComponent(customerSearch)}&pageSize=20`);
        setCustomerOptions(data.items);
      } catch {
        setCustomerOptions([]);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [formOpen, customerSearch]);

  async function refreshDetail(id: string) {
    const data = await apiFetch<{ invoice: InvoiceDetail }>(`/api/invoices/${id}`);
    setDetail(data.invoice);
    return data.invoice;
  }

  function openNew() {
    const today = todayInput();
    setEditingId(null);
    setFormError('');
    setForm({
      customerId: '', customerName: '', customerPhone: '', customerEmail: '', customerGstin: '', billingAddress: '',
      invoiceDate: today, dueDate: addDaysInput(today, 15), notes: '', items: [emptyItem()],
    });
    setFormOpen(true);
  }

  async function openEdit(id: string) {
    try {
      const invoice = detail?.id === id ? detail : await refreshDetail(id);
      setEditingId(invoice.id);
      setFormError('');
      setForm({
        customerId: invoice.customerId ?? '',
        customerName: invoice.customerName,
        customerPhone: invoice.customerPhone ?? '',
        customerEmail: invoice.customerEmail ?? '',
        customerGstin: invoice.customerGstin ?? '',
        billingAddress: invoice.billingAddress ?? '',
        invoiceDate: dateInput(invoice.invoiceDate),
        dueDate: dateInput(invoice.dueDate),
        notes: invoice.notes ?? '',
        items: invoice.items.map((item) => ({
          description: item.description,
          hsnCode: item.hsnCode ?? '',
          quantity: String(item.quantity),
          unitPrice: String(item.unitPrice),
          gstRate: String(item.gstRate),
        })),
      });
      setDetail(null);
      setFormOpen(true);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not open the invoice.', 'error');
    }
  }

  async function selectCustomer(id: string) {
    setForm((prev) => ({ ...prev, customerId: id }));
    if (!id) return;
    try {
      const data = await apiFetch<{ customer: Record<string, unknown> }>(`/api/customers/${id}`);
      const c = data.customer as unknown as CustomerOption;
      setForm((prev) => ({
        ...prev,
        customerId: id,
        customerName: c.name,
        customerPhone: c.phone ?? '',
        customerEmail: c.email ?? '',
        billingAddress: customerAddress(c),
      }));
    } catch {
      // Keep the selected id; the user can fill the fields manually.
    }
  }

  function setItem(index: number, patch: Partial<FormItem>) {
    setForm((prev) => ({ ...prev, items: prev.items.map((item, i) => (i === index ? { ...item, ...patch } : item)) }));
  }

  const totals = React.useMemo(() => {
    let subtotal = 0;
    let gst = 0;
    for (const item of form.items) {
      const m = lineMath(item);
      subtotal = round2(subtotal + m.taxable);
      gst = round2(gst + m.gst);
    }
    return { subtotal, gst, total: round2(subtotal + gst) };
  }, [form.items]);

  async function saveInvoice(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    setFormBusy(true);
    try {
      const payload = {
        customerId: form.customerId || null,
        customerName: form.customerName,
        customerPhone: form.customerPhone || null,
        customerEmail: form.customerEmail || null,
        customerGstin: form.customerGstin || null,
        billingAddress: form.billingAddress || null,
        invoiceDate: form.invoiceDate,
        dueDate: form.dueDate,
        notes: form.notes || null,
        items: form.items.map((item) => ({
          description: item.description,
          hsnCode: item.hsnCode || null,
          quantity: Number(item.quantity),
          unitPrice: Number(item.unitPrice),
          gstRate: Number(item.gstRate) || 0,
        })),
      };
      if (editingId) {
        await apiFetch(`/api/invoices/${editingId}`, { method: 'PUT', json: payload });
        toast('Invoice updated.', 'success');
      } else {
        const res = await apiFetch<{ invoice: { invoiceNumber: string } }>('/api/invoices', { method: 'POST', json: payload });
        toast(`Invoice ${res.invoice.invoiceNumber} saved as draft.`, 'success');
      }
      setFormOpen(false);
      setEditingId(null);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save the invoice.');
    } finally {
      setFormBusy(false);
    }
  }

  async function runDetailAction(action: 'send' | 'cancel' | 'delete') {
    if (!detail) return;
    if (action === 'delete' && !window.confirm(`Delete draft invoice ${detail.invoiceNumber}?`)) return;
    if (action === 'cancel' && !window.confirm(`Cancel invoice ${detail.invoiceNumber}?`)) return;
    setDetailBusy(true);
    try {
      if (action === 'delete') {
        await apiFetch(`/api/invoices/${detail.id}`, { method: 'DELETE' });
        toast('Draft invoice deleted.', 'success');
        setDetail(null);
      } else {
        const res = await apiFetch<{ invoice: InvoiceDetail }>(`/api/invoices/${detail.id}/${action}`, { method: 'POST' });
        setDetail(res.invoice);
        toast(action === 'send' ? 'Invoice marked as sent.' : 'Invoice cancelled.', 'success');
      }
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update the invoice.', 'error');
    } finally {
      setDetailBusy(false);
    }
  }

  function openPayment(invoice: InvoiceDetail) {
    const balance = round2(Math.max(0, invoice.totalAmount - paidOf(invoice)));
    setPaymentFor(invoice);
    setPaymentError('');
    setPayment({ amount: balance > 0 ? String(balance) : '', paidOn: todayInput(), method: 'UPI', reference: '', notes: '' });
  }

  async function savePayment(e: React.FormEvent) {
    e.preventDefault();
    if (!paymentFor) return;
    setPaymentError('');
    setPaymentBusy(true);
    try {
      const res = await apiFetch<{ invoice: InvoiceDetail }>(`/api/invoices/${paymentFor.id}/payments`, {
        method: 'POST',
        json: {
          amount: Number(payment.amount),
          paidOn: payment.paidOn || null,
          method: payment.method || null,
          reference: payment.reference || null,
          notes: payment.notes || null,
        },
      });
      setPaymentFor(null);
      if (detail?.id === res.invoice.id) setDetail(res.invoice);
      toast('Payment recorded.', 'success');
      await load();
    } catch (err) {
      setPaymentError(err instanceof Error ? err.message : 'Could not record the payment.');
    } finally {
      setPaymentBusy(false);
    }
  }

  async function removePayment(paymentId: string) {
    if (!detail) return;
    if (!window.confirm('Delete this payment? The balance due will increase.')) return;
    setDetailBusy(true);
    try {
      await apiFetch(`/api/invoices/payments/${paymentId}`, { method: 'DELETE' });
      await refreshDetail(detail.id);
      toast('Payment deleted.', 'success');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not delete the payment.', 'error');
    } finally {
      setDetailBusy(false);
    }
  }

  const detailPaid = detail ? paidOf(detail) : 0;
  const detailBalance = detail ? round2(Math.max(0, detail.totalAmount - detailPaid)) : 0;
  let detailState: DisplayState | null = null;
  if (detail) {
    if (detail.status === 'DRAFT' || detail.status === 'CANCELLED') detailState = detail.status;
    else if (detailBalance <= 0.004) detailState = 'PAID';
    else if (detailPaid > 0.004) detailState = 'PARTIAL';
    else if (new Date(detail.dueDate).getTime() < new Date(`${todayInput()}T00:00:00.000Z`).getTime()) detailState = 'OVERDUE';
    else detailState = 'UNPAID';
  }

  return (
    <div>
      <PageHeader
        title="Invoices"
        description="Create invoices, track what is unpaid or overdue, and record payments. Export the list as CSV for your CA."
        actions={
          <>
            <Button variant="secondary" onClick={() => { window.location.href = `/api/invoices/export${queryString(searchInput, stateFilter)}`; }}>
              <Download /> Export CSV
            </Button>
            <Button onClick={openNew}><Plus /> New invoice</Button>
          </>
        }
      />

      <FinanceNav />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card><CardContent className="p-0"><button type="button" onClick={() => { setStateFilter('UNPAID'); void load(searchInput, 'UNPAID'); }} className="w-full rounded-2xl px-4 py-3.5 text-left transition-colors hover:bg-neutral-50" aria-pressed={stateFilter === 'UNPAID'} title="Show unpaid invoices"><p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Outstanding</p><p className="mt-1 text-2xl font-bold tabular-nums text-ink">{formatCurrency(summary.outstanding)}</p><p className="mt-0.5 text-[11px] text-neutral-400">Click to show unpaid</p></button></CardContent></Card>
        <Card><CardContent className="p-0"><button type="button" onClick={() => { setStateFilter('OVERDUE'); void load(searchInput, 'OVERDUE'); }} className="w-full rounded-2xl px-4 py-3.5 text-left transition-colors hover:bg-neutral-50" aria-pressed={stateFilter === 'OVERDUE'} title="Show overdue invoices"><p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Overdue</p><p className="mt-1 text-2xl font-bold tabular-nums text-red-600">{formatCurrency(summary.overdue)}</p><p className="mt-0.5 text-[11px] text-neutral-400">Click to show overdue</p></button></CardContent></Card>
        <Card><CardContent className="p-0"><button type="button" onClick={() => { setStateFilter('PAID'); void load(searchInput, 'PAID'); }} className="w-full rounded-2xl px-4 py-3.5 text-left transition-colors hover:bg-neutral-50" aria-pressed={stateFilter === 'PAID'} title="Show paid invoices"><p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Paid this month</p><p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">{formatCurrency(summary.paidThisMonth)}</p><p className="mt-0.5 text-[11px] text-neutral-400">Click to show paid</p></button></CardContent></Card>
        <Card><CardContent className="p-0"><button type="button" onClick={() => { setStateFilter('DRAFT'); void load(searchInput, 'DRAFT'); }} className="w-full rounded-2xl px-4 py-3.5 text-left transition-colors hover:bg-neutral-50" aria-pressed={stateFilter === 'DRAFT'} title="Show draft invoices"><p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Drafts</p><p className="mt-1 text-2xl font-bold tabular-nums text-ink">{summary.draftCount}</p><p className="mt-0.5 text-[11px] text-neutral-400">Click to show drafts</p></button></CardContent></Card>
      </div>

      <FilterBar onSubmit={(e) => { e.preventDefault(); void load(); }}>
        <SearchInput value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search invoice number, customer, phone or GSTIN" aria-label="Search invoices" />
        <Select value={stateFilter} onChange={(e) => { setStateFilter(e.target.value); void load(searchInput, e.target.value); }} aria-label="Filter by state" className="w-[170px]">
          {STATE_FILTERS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </Select>
        <Button type="submit" variant="secondary" loading={loading}>Search</Button>
        {searchInput || stateFilter ? (
          <Button type="button" variant="ghost" onClick={() => { setSearchInput(''); setStateFilter(''); void load('', ''); }}>Clear</Button>
        ) : null}
      </FilterBar>

      <div className="table-wrap">
        {rows.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No invoices found"
            description={initial.search || initial.state ? 'Try another search or filter.' : 'Click New invoice to create your first invoice.'}
          />
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Invoice date</th>
                <th>Due date</th>
                <th className="text-right">Total</th>
                <th className="text-right">Paid</th>
                <th className="text-right">Balance</th>
                <th>State</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <button type="button" onClick={() => { void refreshDetail(row.id).catch((err) => toast(err instanceof Error ? err.message : 'Could not open the invoice.', 'error')); }} className="text-left font-semibold text-ink hover:underline">
                      {row.invoiceNumber}
                    </button>
                    <p className="text-xs text-neutral-600">{row.customerName}{row.customerPhone ? ` · ${row.customerPhone}` : ''}</p>
                  </td>
                  <td className="text-sm">{formatDate(row.invoiceDate)}</td>
                  <td className="text-sm">{formatDate(row.dueDate)}</td>
                  <td className="text-right tabular-nums font-semibold">{formatCurrency(row.totalAmount)}</td>
                  <td className="text-right tabular-nums">{formatCurrency(row.paidAmount)}</td>
                  <td className="text-right tabular-nums font-semibold">{formatCurrency(row.balance)}</td>
                  <td><Badge variant={statusVariant(row.state)}>{STATE_LABELS[row.state]}</Badge></td>
                  <td>
                    <div className="flex items-center justify-end gap-1">
                      <Button size="sm" variant="secondary" onClick={() => { void refreshDetail(row.id).catch((err) => toast(err instanceof Error ? err.message : 'Could not open the invoice.', 'error')); }}>View</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {totalPages > 1 ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-neutral-500">
            Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}
          </p>
          <div className="flex items-center gap-2">
            <Select value={pageSize} onChange={(e) => { void load(searchInput, stateFilter, 1, Number(e.target.value)); }} aria-label="Page size" className="w-[120px]">
              <option value={25}>25 per page</option>
              <option value={50}>50 per page</option>
              <option value={100}>100 per page</option>
            </Select>
            <Button variant="secondary" size="sm" disabled={page <= 1 || loading} onClick={() => { void load(searchInput, stateFilter, page - 1, pageSize); }}>Previous</Button>
            <Button variant="secondary" size="sm" disabled={page >= totalPages || loading} onClick={() => { void load(searchInput, stateFilter, page + 1, pageSize); }}>Next</Button>
          </div>
        </div>
      ) : null}

      {/* Invoice detail dialog */}
      <Dialog
        open={Boolean(detail)}
        onClose={() => { if (!detailBusy) setDetail(null); }}
        title={detail ? `Invoice ${detail.invoiceNumber}` : 'Invoice'}
        description={detail ? `${detail.customerName} · Due ${formatDate(detail.dueDate)}` : undefined}
        size="lg"
        footer={detail ? (
          <>
            <Button variant="secondary" onClick={() => { window.open(`/api/invoices/${detail.id}/pdf`, '_blank', 'noreferrer'); }}>
              <Download /> PDF
            </Button>
            {detail.status === 'DRAFT' ? (
              <>
                <Button variant="secondary" disabled={detailBusy} onClick={() => { void openEdit(detail.id); }}><Pencil /> Edit</Button>
                <Button variant="destructive" disabled={detailBusy} onClick={() => { void runDetailAction('delete'); }}><Trash2 /> Delete</Button>
                <Button disabled={detailBusy} onClick={() => { void runDetailAction('send'); }}><Send /> Mark sent</Button>
              </>
            ) : null}
            {detail.status === 'SENT' ? (
              <>
                {detail.payments.length === 0 ? (
                  <Button variant="secondary" disabled={detailBusy} onClick={() => { void runDetailAction('cancel'); }}><Ban /> Cancel</Button>
                ) : null}
                {detailBalance > 0 ? (
                  <Button disabled={detailBusy} onClick={() => openPayment(detail)}><CreditCard /> Record payment</Button>
                ) : null}
              </>
            ) : null}
          </>
        ) : undefined}
      >
        {detail ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {detailState ? <Badge variant={statusVariant(detailState)}>{STATE_LABELS[detailState]}</Badge> : null}
              <span className="text-xs text-neutral-500">Invoice date {formatDate(detail.invoiceDate)}</span>
            </div>
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-xl border border-neutral-200 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Bill to</p>
                <p className="mt-1 font-semibold text-ink">{detail.customerName}</p>
                {detail.billingAddress ? <p className="mt-1 whitespace-pre-line text-xs text-neutral-600">{detail.billingAddress}</p> : null}
                {detail.customerPhone ? <p className="mt-1 text-xs text-neutral-600">Phone: {detail.customerPhone}</p> : null}
                {detail.customerEmail ? <p className="text-xs text-neutral-600">Email: {detail.customerEmail}</p> : null}
                {detail.customerGstin ? <p className="text-xs text-neutral-600">GSTIN: <span className="font-mono">{detail.customerGstin}</span></p> : null}
              </div>
              <div className="rounded-xl border border-neutral-200 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Amounts</p>
                <dl className="mt-2 space-y-1 tabular-nums">
                  <div className="flex justify-between"><dt className="text-neutral-600">Subtotal</dt><dd>{formatCurrency(detail.subtotal)}</dd></div>
                  <div className="flex justify-between"><dt className="text-neutral-600">GST</dt><dd>{formatCurrency(detail.gstAmount)}</dd></div>
                  <div className="flex justify-between border-t border-neutral-200 pt-1 font-semibold"><dt>Total</dt><dd>{formatCurrency(detail.totalAmount)}</dd></div>
                  <div className="flex justify-between text-emerald-700"><dt>Paid</dt><dd>{formatCurrency(detailPaid)}</dd></div>
                  <div className="flex justify-between font-semibold"><dt>Balance due</dt><dd>{formatCurrency(detailBalance)}</dd></div>
                </dl>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-neutral-200">
              <table className="data-table">
                <thead>
                  <tr><th>Description</th><th className="text-right">Qty</th><th className="text-right">Price</th><th className="text-right">GST %</th><th className="text-right">Total</th></tr>
                </thead>
                <tbody>
                  {detail.items.map((item) => (
                    <tr key={item.id}>
                      <td className="text-sm">{item.description}{item.hsnCode ? <span className="text-xs text-neutral-500"> · HSN {item.hsnCode}</span> : null}</td>
                      <td className="text-right tabular-nums">{item.quantity}</td>
                      <td className="text-right tabular-nums">{formatCurrency(item.unitPrice)}</td>
                      <td className="text-right tabular-nums">{item.gstRate}%</td>
                      <td className="text-right tabular-nums font-semibold">{formatCurrency(item.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {detail.notes ? <p className="whitespace-pre-line rounded-xl bg-neutral-50 p-3 text-xs text-neutral-600">{detail.notes}</p> : null}

            <div>
              <p className="mb-2 text-sm font-semibold text-ink">Payments</p>
              {detail.payments.length === 0 ? (
                <p className="text-xs text-neutral-500">No payments recorded yet.</p>
              ) : (
                <ul className="space-y-2">
                  {detail.payments.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200 px-3 py-2 text-sm">
                      <div>
                        <p className="font-semibold tabular-nums text-ink">{formatCurrency(p.amount)} <span className="font-normal text-neutral-500">on {formatDate(p.paidOn)}</span></p>
                        <p className="text-xs text-neutral-500">
                          {[p.method, p.reference, p.notes, p.createdBy?.name].filter(Boolean).join(' · ') || 'Payment'}
                        </p>
                      </div>
                      <Button size="sm" variant="ghost" disabled={detailBusy} onClick={() => { void removePayment(p.id); }} aria-label="Delete payment"><X /> Delete</Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </Dialog>

      {/* Create / edit dialog */}
      <Dialog
        open={formOpen}
        onClose={() => { if (!formBusy) setFormOpen(false); }}
        title={editingId ? 'Edit invoice' : 'New invoice'}
        description="Add the customer and line items. GST and totals are calculated for you."
        size="xl"
        footer={
          <>
            <Button variant="secondary" disabled={formBusy} onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button type="submit" form="invoice-form" loading={formBusy}>
              {editingId ? 'Save changes' : 'Save as draft'}
            </Button>
          </>
        }
      >
        <form id="invoice-form" onSubmit={saveInvoice} className="space-y-4">
          {formError ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{formError}</p> : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Find existing customer" htmlFor="inv-customer-search">
              <Input id="inv-customer-search" value={customerSearch} onChange={(e) => setCustomerSearch(e.target.value)} placeholder="Type a name, phone or city" />
            </Field>
            <Field label="Existing customer (optional)" htmlFor="inv-customer">
              <Select id="inv-customer" value={form.customerId} onChange={(e) => { void selectCustomer(e.target.value); }}>
                <option value="">— New or walk-in customer —</option>
                {customerOptions.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}
              </Select>
            </Field>
            <Field label="Customer name" htmlFor="inv-name">
              <Input id="inv-name" required maxLength={150} value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} />
            </Field>
            <Field label="Phone" htmlFor="inv-phone">
              <Input id="inv-phone" maxLength={30} value={form.customerPhone} onChange={(e) => setForm({ ...form, customerPhone: e.target.value })} />
            </Field>
            <Field label="Email" htmlFor="inv-email">
              <Input id="inv-email" type="email" maxLength={200} value={form.customerEmail} onChange={(e) => setForm({ ...form, customerEmail: e.target.value })} />
            </Field>
            <Field label="Customer GSTIN" htmlFor="inv-gstin">
              <Input id="inv-gstin" maxLength={20} value={form.customerGstin} onChange={(e) => setForm({ ...form, customerGstin: e.target.value.toUpperCase() })} className="font-mono uppercase" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Invoice date" htmlFor="inv-date">
                <Input id="inv-date" type="date" required value={form.invoiceDate} onChange={(e) => setForm({ ...form, invoiceDate: e.target.value })} />
              </Field>
              <Field label="Due date" htmlFor="inv-due">
                <Input id="inv-due" type="date" required value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
              </Field>
            </div>
            <Field label="Billing address" htmlFor="inv-address" className="sm:col-span-2">
              <Textarea id="inv-address" rows={2} maxLength={1000} value={form.billingAddress} onChange={(e) => setForm({ ...form, billingAddress: e.target.value })} />
            </Field>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-ink">Line items</p>
              <Button type="button" size="sm" variant="secondary" onClick={() => setForm((prev) => ({ ...prev, items: [...prev.items, emptyItem()] }))}><Plus /> Add item</Button>
            </div>
            <div className="overflow-x-auto rounded-xl border border-neutral-200">
              <div className="min-w-[720px] p-2">
                <div className="grid grid-cols-[minmax(190px,1fr)_90px_76px_110px_76px_104px_32px] gap-2 px-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                  <span>Description</span><span>HSN</span><span>Qty</span><span>Unit price</span><span>GST %</span><span className="text-right">Line total</span><span />
                </div>
                <div className="space-y-2">
                  {form.items.map((item, index) => {
                    const math = lineMath(item);
                    return (
                      <div key={index} className="grid grid-cols-[minmax(190px,1fr)_90px_76px_110px_76px_104px_32px] items-center gap-2">
                        <Input value={item.description} onChange={(e) => setItem(index, { description: e.target.value })} placeholder="Item or service" aria-label={`Line ${index + 1} description`} required />
                        <Input value={item.hsnCode} onChange={(e) => setItem(index, { hsnCode: e.target.value })} placeholder="HSN" aria-label={`Line ${index + 1} HSN`} />
                        <Input type="number" min="0.01" step="0.01" value={item.quantity} onChange={(e) => setItem(index, { quantity: e.target.value })} aria-label={`Line ${index + 1} quantity`} required />
                        <Input type="number" min="0" step="0.01" value={item.unitPrice} onChange={(e) => setItem(index, { unitPrice: e.target.value })} placeholder="0.00" aria-label={`Line ${index + 1} unit price`} required />
                        <Input type="number" min="0" max="100" step="0.01" value={item.gstRate} onChange={(e) => setItem(index, { gstRate: e.target.value })} aria-label={`Line ${index + 1} GST rate`} />
                        <span className="text-right text-sm font-semibold tabular-nums">{formatCurrency(math.total)}</span>
                        <Button type="button" size="icon" variant="ghost" disabled={form.items.length === 1} onClick={() => setForm((prev) => ({ ...prev, items: prev.items.filter((_, i) => i !== index) }))} aria-label={`Remove line ${index + 1}`}><X /></Button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <dl className="w-full max-w-xs space-y-1 text-sm tabular-nums">
                <div className="flex justify-between"><dt className="text-neutral-600">Subtotal</dt><dd>{formatCurrency(totals.subtotal)}</dd></div>
                <div className="flex justify-between"><dt className="text-neutral-600">GST</dt><dd>{formatCurrency(totals.gst)}</dd></div>
                <div className="flex justify-between border-t border-neutral-200 pt-1 text-base font-bold"><dt>Total</dt><dd>{formatCurrency(totals.total)}</dd></div>
              </dl>
            </div>
          </div>

          <Field label="Notes (optional)" htmlFor="inv-notes">
            <Textarea id="inv-notes" rows={2} maxLength={2000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
        </form>
      </Dialog>

      {/* Record payment dialog */}
      <Dialog
        open={Boolean(paymentFor)}
        onClose={() => { if (!paymentBusy) setPaymentFor(null); }}
        title="Record payment"
        description={paymentFor ? `Invoice ${paymentFor.invoiceNumber} · Balance ${formatCurrency(round2(Math.max(0, paymentFor.totalAmount - paidOf(paymentFor))))}` : undefined}
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={paymentBusy} onClick={() => setPaymentFor(null)}>Cancel</Button>
            <Button type="submit" form="payment-form" loading={paymentBusy}><CheckCircle2 /> Save payment</Button>
          </>
        }
      >
        <form id="payment-form" onSubmit={savePayment} className="space-y-3">
          {paymentError ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{paymentError}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Amount received" htmlFor="pay-amount">
              <Input id="pay-amount" type="number" min="0.01" step="0.01" required value={payment.amount} onChange={(e) => setPayment({ ...payment, amount: e.target.value })} />
            </Field>
            <Field label="Payment date" htmlFor="pay-date">
              <Input id="pay-date" type="date" required value={payment.paidOn} onChange={(e) => setPayment({ ...payment, paidOn: e.target.value })} />
            </Field>
            <Field label="Method" htmlFor="pay-method">
              <Select id="pay-method" value={payment.method} onChange={(e) => setPayment({ ...payment, method: e.target.value })}>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </Select>
            </Field>
            <Field label="Reference (UTR / cheque no.)" htmlFor="pay-ref">
              <Input id="pay-ref" maxLength={120} value={payment.reference} onChange={(e) => setPayment({ ...payment, reference: e.target.value })} />
            </Field>
            <Field label="Notes (optional)" htmlFor="pay-notes" className="sm:col-span-2">
              <Input id="pay-notes" maxLength={500} value={payment.notes} onChange={(e) => setPayment({ ...payment, notes: e.target.value })} />
            </Field>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
