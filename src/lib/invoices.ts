import { Prisma } from '@prisma/client';
type InvoiceStatus = string;
import { prisma } from './db';
import { ApiError } from './http';
import { auditSafe } from './audit';
import { nextDocumentNumber } from './numbering';
import type { SessionUser } from './auth';
import { startOfTodayUtc } from './customers';
import { utcTimestamp } from './sql-utils';

/** State shown to the user: stored status plus payment and due-date facts. */
export type InvoiceDisplayState = 'DRAFT' | 'CANCELLED' | 'UNPAID' | 'PARTIAL' | 'PAID' | 'OVERDUE';

export const INVOICE_STATE_LABELS: Record<InvoiceDisplayState, string> = {
  DRAFT: 'Draft',
  CANCELLED: 'Cancelled',
  UNPAID: 'Unpaid',
  PARTIAL: 'Part paid',
  PAID: 'Paid',
  OVERDUE: 'Overdue',
};

export const invoiceInclude = {
  customer: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  items: { orderBy: { sortOrder: 'asc' as const } },
  payments: {
    orderBy: { paidOn: 'desc' as const },
    include: { createdBy: { select: { id: true, name: true } } },
  },
} satisfies Prisma.InvoiceInclude;

export type InvoiceDetail = Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }>;

export interface InvoiceItemInput {
  description: string;
  hsnCode?: string | null;
  quantity: number;
  unitPrice: number;
  gstRate?: number;
}

export interface InvoiceInput {
  customerId?: string | null;
  customerName?: string;
  customerPhone?: string | null;
  customerEmail?: string | null;
  customerGstin?: string | null;
  billingAddress?: string | null;
  invoiceDate?: string;
  dueDate: string;
  notes?: string | null;
  items: InvoiceItemInput[];
}

export interface InvoicePaymentInput {
  amount: number;
  paidOn?: string | null;
  method?: string | null;
  reference?: string | null;
  notes?: string | null;
}

export interface InvoiceListRow {
  id: string;
  invoiceNumber: string;
  customerId: string | null;
  customerName: string;
  customerPhone: string | null;
  customerGstin: string | null;
  invoiceDate: Date;
  dueDate: Date;
  status: InvoiceStatus;
  state: InvoiceDisplayState;
  subtotal: number;
  gstAmount: number;
  totalAmount: number;
  paidAmount: number;
  balance: number;
  paymentCount: number;
}

export interface InvoiceSummary {
  outstanding: number;
  overdue: number;
  paidThisMonth: number;
  draftCount: number;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TX_OPTIONS = { maxWait: 10_000, timeout: 15_000 };

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function parseDateField(value: string | undefined, fallback: Date, code: string, label: string): Date {
  if (value === undefined || value === null || value === '') return fallback;
  if (!DATE_PATTERN.test(value)) {
    throw new ApiError(422, `${label} must use the YYYY-MM-DD format.`, code);
  }
  const date = new Date(`${value}T12:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new ApiError(422, `${label} is not a valid date.`, code);
  }
  return date;
}

function dateOnly(value: Date): string {
  return new Date(value).toISOString().slice(0, 10);
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim().slice(0, max);
  return text || null;
}

export interface CalculatedItem {
  description: string;
  hsnCode: string | null;
  quantity: number;
  unitPrice: number;
  gstRate: number;
  taxableAmount: number;
  gstAmount: number;
  lineTotal: number;
  sortOrder: number;
}

export function calculateInvoiceItems(items: InvoiceItemInput[]) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new ApiError(422, 'An invoice needs at least one line item.', 'EMPTY_INVOICE');
  }
  if (items.length > 200) {
    throw new ApiError(422, 'An invoice can have at most 200 line items.', 'TOO_MANY_ITEMS');
  }
  let subtotal = 0;
  let gstTotal = 0;
  const rows: CalculatedItem[] = items.map((item, index) => {
    const description = cleanText(item.description, 300);
    if (!description) {
      throw new ApiError(422, `Line ${index + 1}: enter a description.`, 'INVALID_ITEM');
    }
    const quantity = Number(item.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new ApiError(422, `Line ${index + 1}: quantity must be more than 0.`, 'INVALID_QUANTITY');
    }
    const unitPrice = Number(item.unitPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new ApiError(422, `Line ${index + 1}: enter a valid price.`, 'INVALID_PRICE');
    }
    const gstRate = item.gstRate === undefined || item.gstRate === null ? 0 : Number(item.gstRate);
    if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) {
      throw new ApiError(422, `Line ${index + 1}: GST rate must be between 0 and 100.`, 'INVALID_GST_RATE');
    }
    const taxableAmount = round2(quantity * unitPrice);
    const gstAmount = round2((taxableAmount * gstRate) / 100);
    const lineTotal = round2(taxableAmount + gstAmount);
    subtotal = round2(subtotal + taxableAmount);
    gstTotal = round2(gstTotal + gstAmount);
    return {
      description,
      hsnCode: cleanText(item.hsnCode, 20),
      quantity: round2(quantity),
      unitPrice: round2(unitPrice),
      gstRate: round2(gstRate),
      taxableAmount,
      gstAmount,
      lineTotal,
      sortOrder: index,
    };
  });
  return { rows, subtotal, gstAmount: gstTotal, totalAmount: round2(subtotal + gstTotal) };
}

function customerAddress(c: {
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  pincode: string;
  country: string;
}): string {
  return [c.addressLine1, c.addressLine2, `${c.city}, ${c.state} - ${c.pincode}`, c.country]
    .filter((part) => part && String(part).trim())
    .join('\n');
}

async function resolveCustomerFields(input: InvoiceInput) {
  let customerId: string | null = null;
  if (input.customerId) {
    const customer = await prisma.customer.findUnique({ where: { id: input.customerId } });
    if (!customer) throw new ApiError(422, 'Select a valid customer.', 'INVALID_CUSTOMER');
    customerId = customer.id;
    const customerName = cleanText(input.customerName, 150) ?? customer.name;
    return {
      customerId,
      customerName,
      customerPhone: cleanText(input.customerPhone, 30) ?? customer.phone,
      customerEmail: cleanText(input.customerEmail, 200) ?? customer.email,
      customerGstin: cleanText(input.customerGstin, 20)?.toUpperCase() ?? null,
      billingAddress: cleanText(input.billingAddress, 1000) ?? customerAddress(customer),
    };
  }
  const customerName = cleanText(input.customerName, 150);
  if (!customerName) throw new ApiError(422, 'Enter the customer name.', 'CUSTOMER_REQUIRED');
  return {
    customerId,
    customerName,
    customerPhone: cleanText(input.customerPhone, 30),
    customerEmail: cleanText(input.customerEmail, 200),
    customerGstin: cleanText(input.customerGstin, 20)?.toUpperCase() ?? null,
    billingAddress: cleanText(input.billingAddress, 1000),
  };
}

export function invoiceState(
  invoice: { status: InvoiceStatus; dueDate: Date; totalAmount: Prisma.Decimal | number; payments: { amount: Prisma.Decimal | number }[] },
  now = new Date(),
): { state: InvoiceDisplayState; paidAmount: number; balance: number } {
  const total = Number(invoice.totalAmount);
  const paidAmount = round2(invoice.payments.reduce((sum, p) => sum + Number(p.amount), 0));
  const balance = round2(Math.max(0, total - paidAmount));
  let state: InvoiceDisplayState;
  if (invoice.status === 'CANCELLED') state = 'CANCELLED';
  else if (invoice.status === 'DRAFT') state = 'DRAFT';
  else if (balance <= 0.004) state = 'PAID';
  else if (paidAmount > 0.004) state = 'PARTIAL';
  else if (new Date(invoice.dueDate).getTime() < startOfTodayUtc(now).getTime()) state = 'OVERDUE';
  else state = 'UNPAID';
  return { state, paidAmount, balance: balance <= 0.004 ? 0 : balance };
}

export async function createInvoice(input: InvoiceInput, user: SessionUser) {
  const customer = await resolveCustomerFields(input);
  const calc = calculateInvoiceItems(input.items);
  const invoiceDate = parseDateField(input.invoiceDate, new Date(`${dateOnly(new Date())}T12:00:00.000Z`), 'INVALID_DATE', 'Invoice date');
  if (!input.dueDate || !DATE_PATTERN.test(input.dueDate)) {
    throw new ApiError(422, 'Enter the due date in YYYY-MM-DD format.', 'DUE_DATE_REQUIRED');
  }
  const dueDate = parseDateField(input.dueDate, invoiceDate, 'INVALID_DUE_DATE', 'Due date');
  if (dueDate.getTime() < invoiceDate.getTime()) {
    throw new ApiError(422, 'Due date cannot be before the invoice date.', 'INVALID_DUE_DATE');
  }
  const notes = cleanText(input.notes, 2000);

  const invoice = await prisma.$transaction(async (tx) => {
    const invoiceNumber = await nextDocumentNumber(tx, 'INV', invoiceDate);
    return tx.invoice.create({
      data: {
        invoiceNumber,
        ...customer,
        invoiceDate,
        dueDate,
        notes,
        subtotal: calc.subtotal,
        gstAmount: calc.gstAmount,
        totalAmount: calc.totalAmount,
        createdById: user.id,
        items: { create: calc.rows },
      },
      include: invoiceInclude,
    });
  }, TX_OPTIONS);

  await auditSafe({
    userId: user.id,
    action: 'INVOICE_CREATED',
    entityType: 'INVOICE',
    entityId: invoice.id,
    details: { invoiceNumber: invoice.invoiceNumber, customerName: invoice.customerName, totalAmount: Number(invoice.totalAmount) },
  });
  return invoice;
}

export async function getInvoice(id: string) {
  return prisma.invoice.findUnique({ where: { id }, include: invoiceInclude });
}

export async function updateInvoice(id: string, input: InvoiceInput, user: SessionUser) {
  const customer = await resolveCustomerFields(input);
  const calc = calculateInvoiceItems(input.items);
  const notes = cleanText(input.notes, 2000);

  const invoice = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${id} FOR UPDATE`;
    const existing = await tx.invoice.findUnique({ where: { id }, include: { payments: { select: { id: true } } } });
    if (!existing) throw new ApiError(404, 'Invoice not found.', 'INVOICE_NOT_FOUND');
    if (existing.status !== 'DRAFT') {
      throw new ApiError(409, 'Only draft invoices can be edited.', 'INVOICE_NOT_DRAFT');
    }
    if (existing.payments.length > 0) {
      throw new ApiError(409, 'This invoice has payments and cannot be edited.', 'INVOICE_HAS_PAYMENTS');
    }
    const invoiceDate = parseDateField(input.invoiceDate, existing.invoiceDate, 'INVALID_DATE', 'Invoice date');
    if (!input.dueDate || !DATE_PATTERN.test(input.dueDate)) {
      throw new ApiError(422, 'Enter the due date in YYYY-MM-DD format.', 'DUE_DATE_REQUIRED');
    }
    const dueDate = parseDateField(input.dueDate, existing.dueDate, 'INVALID_DUE_DATE', 'Due date');
    if (dueDate.getTime() < invoiceDate.getTime()) {
      throw new ApiError(422, 'Due date cannot be before the invoice date.', 'INVALID_DUE_DATE');
    }
    await tx.invoiceItem.deleteMany({ where: { invoiceId: id } });
    return tx.invoice.update({
      where: { id },
      data: {
        ...customer,
        invoiceDate,
        dueDate,
        notes,
        subtotal: calc.subtotal,
        gstAmount: calc.gstAmount,
        totalAmount: calc.totalAmount,
        items: { create: calc.rows },
      },
      include: invoiceInclude,
    });
  }, TX_OPTIONS);

  await auditSafe({
    userId: user.id,
    action: 'INVOICE_UPDATED',
    entityType: 'INVOICE',
    entityId: id,
    details: { invoiceNumber: invoice.invoiceNumber, totalAmount: Number(invoice.totalAmount) },
  });
  return invoice;
}

export async function sendInvoice(id: string, user: SessionUser) {
  const invoice = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${id} FOR UPDATE`;
    const existing = await tx.invoice.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, 'Invoice not found.', 'INVOICE_NOT_FOUND');
    if (existing.status !== 'DRAFT') {
      throw new ApiError(409, `Only draft invoices can be sent. This invoice is ${existing.status}.`, 'INVALID_INVOICE_STATUS');
    }
    return tx.invoice.update({ where: { id }, data: { status: 'SENT' }, include: invoiceInclude });
  }, TX_OPTIONS);
  await auditSafe({ userId: user.id, action: 'INVOICE_SENT', entityType: 'INVOICE', entityId: id, details: { invoiceNumber: invoice.invoiceNumber } });
  return invoice;
}

export async function cancelInvoice(id: string, user: SessionUser) {
  const invoice = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${id} FOR UPDATE`;
    const existing = await tx.invoice.findUnique({ where: { id }, include: { payments: { select: { id: true } } } });
    if (!existing) throw new ApiError(404, 'Invoice not found.', 'INVOICE_NOT_FOUND');
    if (existing.status === 'CANCELLED') {
      throw new ApiError(409, 'This invoice is already cancelled.', 'INVALID_INVOICE_STATUS');
    }
    if (existing.status !== 'SENT') {
      throw new ApiError(409, 'Only sent invoices can be cancelled.', 'INVALID_INVOICE_STATUS');
    }
    if (existing.payments.length > 0) {
      throw new ApiError(409, 'This invoice has payments. Delete the payments first, then cancel the invoice.', 'INVOICE_HAS_PAYMENTS');
    }
    return tx.invoice.update({ where: { id }, data: { status: 'CANCELLED' }, include: invoiceInclude });
  }, TX_OPTIONS);
  await auditSafe({ userId: user.id, action: 'INVOICE_CANCELLED', entityType: 'INVOICE', entityId: id, details: { invoiceNumber: invoice.invoiceNumber } });
  return invoice;
}

export async function deleteInvoice(id: string, user: SessionUser) {
  const deleted = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${id} FOR UPDATE`;
    const existing = await tx.invoice.findUnique({ where: { id }, include: { payments: { select: { id: true } } } });
    if (!existing) throw new ApiError(404, 'Invoice not found.', 'INVOICE_NOT_FOUND');
    if (existing.status !== 'DRAFT') {
      throw new ApiError(409, 'Only draft invoices can be deleted. Cancel a sent invoice instead.', 'INVOICE_NOT_DRAFT');
    }
    if (existing.payments.length > 0) {
      throw new ApiError(409, 'This invoice has payments and cannot be deleted.', 'INVOICE_HAS_PAYMENTS');
    }
    await tx.invoice.delete({ where: { id } });
    return existing;
  }, TX_OPTIONS);
  await auditSafe({ userId: user.id, action: 'INVOICE_DELETED', entityType: 'INVOICE', entityId: id, details: { invoiceNumber: deleted.invoiceNumber } });
  return { ok: true };
}

export async function recordInvoicePayment(invoiceId: string, input: InvoicePaymentInput, user: SessionUser) {
  const amount = round2(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ApiError(422, 'Payment amount must be more than 0.', 'INVALID_AMOUNT');
  }
  const paidOn = parseDateField(input.paidOn ?? undefined, new Date(), 'INVALID_DATE', 'Payment date');
  const method = cleanText(input.method, 40);
  const reference = cleanText(input.reference, 120);
  const notes = cleanText(input.notes, 500);

  const invoice = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${invoiceId} FOR UPDATE`;
    const existing = await tx.invoice.findUnique({
      where: { id: invoiceId },
      include: { payments: { select: { amount: true } } },
    });
    if (!existing) throw new ApiError(404, 'Invoice not found.', 'INVOICE_NOT_FOUND');
    if (existing.status === 'DRAFT') {
      throw new ApiError(409, 'Send the invoice before you record a payment.', 'INVOICE_NOT_SENT');
    }
    if (existing.status === 'CANCELLED') {
      throw new ApiError(409, 'A cancelled invoice cannot take a payment.', 'INVALID_INVOICE_STATUS');
    }
    const paid = existing.payments.reduce((sum, p) => sum + Number(p.amount), 0);
    const balance = round2(Number(existing.totalAmount) - paid);
    if (balance <= 0.004) {
      throw new ApiError(409, 'This invoice is already fully paid.', 'INVOICE_PAID');
    }
    if (amount > balance + 0.004) {
      throw new ApiError(422, `Payment is more than the balance due (Rs. ${balance.toFixed(2)}).`, 'OVERPAYMENT');
    }
    await tx.invoicePayment.create({
      data: { invoiceId, amount, paidOn, method, reference, notes, createdById: user.id },
    });
    return tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: invoiceInclude });
  }, TX_OPTIONS);

  await auditSafe({
    userId: user.id,
    action: 'INVOICE_PAYMENT_RECORDED',
    entityType: 'INVOICE',
    entityId: invoiceId,
    details: { invoiceNumber: invoice.invoiceNumber, amount },
  });
  return invoice;
}

export async function deleteInvoicePayment(paymentId: string, user: SessionUser) {
  const payment = await prisma.$transaction(async (tx) => {
    const existing = await tx.invoicePayment.findUnique({
      where: { id: paymentId },
      include: { invoice: { select: { id: true, invoiceNumber: true } } },
    });
    if (!existing) throw new ApiError(404, 'Payment not found.', 'PAYMENT_NOT_FOUND');
    await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${existing.invoiceId} FOR UPDATE`;
    const result = await tx.invoicePayment.deleteMany({ where: { id: paymentId } });
    if (result.count === 0) throw new ApiError(404, 'Payment not found.', 'PAYMENT_NOT_FOUND');
    return existing;
  }, TX_OPTIONS);
  await auditSafe({
    userId: user.id,
    action: 'INVOICE_PAYMENT_DELETED',
    entityType: 'INVOICE',
    entityId: payment.invoice.id,
    details: { invoiceNumber: payment.invoice.invoiceNumber, amount: Number(payment.amount) },
  });
  return payment.invoice;
}

/** Builds the list plus a summary of all invoices. Search and state only filter the list. */
export async function listInvoices(filters: { search?: string | null; state?: string | null; page?: number; pageSize?: number } = {}): Promise<{
  items: InvoiceListRow[];
  summary: InvoiceSummary;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const search = String(filters.search ?? '').trim();
  const state = String(filters.state ?? '').trim().toUpperCase();
  const page = Math.max(1, Number(filters.page) || 1);
  const requestedSize = Number(filters.pageSize) || 25;
  const pageSize = [25, 50, 100].includes(requestedSize) ? requestedSize : Math.min(100, Math.max(1, requestedSize));

  const now = new Date();
  const todayStart = new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);

  const conditions: string[] = [];
  const params: unknown[] = [];
  let paramIndex = 1;

  if (search) {
    conditions.push(`(i."invoiceNumber" ILIKE $${paramIndex} OR i."customerName" ILIKE $${paramIndex} OR COALESCE(i."customerPhone", '') ILIKE $${paramIndex} OR COALESCE(i."customerGstin", '') ILIKE $${paramIndex})`);
    params.push(`%${search}%`);
    paramIndex += 1;
  }

  if (state && state !== 'ALL') {
    const paidSubquery = `(SELECT COALESCE(SUM(p.amount), 0) FROM "InvoicePayment" p WHERE p."invoiceId" = i.id)`;
    switch (state) {
      case 'DRAFT':
        conditions.push(`i.status = 'DRAFT'`);
        break;
      case 'CANCELLED':
        conditions.push(`i.status = 'CANCELLED'`);
        break;
      case 'PAID':
        conditions.push(`i.status = 'SENT' AND ${paidSubquery} >= i."totalAmount" - 0.004`);
        break;
      case 'PARTIAL':
        conditions.push(`i.status = 'SENT' AND ${paidSubquery} > 0.004 AND ${paidSubquery} < i."totalAmount" - 0.004`);
        break;
      case 'UNPAID':
        conditions.push(`i.status = 'SENT' AND ${paidSubquery} <= 0.004 AND i."dueDate" >= $${paramIndex}::timestamp`);
        params.push(utcTimestamp(todayStart));
        paramIndex += 1;
        break;
      case 'OVERDUE':
        conditions.push(`i.status = 'SENT' AND ${paidSubquery} <= 0.004 AND i."dueDate" < $${paramIndex}::timestamp`);
        params.push(utcTimestamp(todayStart));
        paramIndex += 1;
        break;
      default:
        break;
    }
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const offset = (page - 1) * pageSize;
  const offsetParam = paramIndex;
  const limitParam = paramIndex + 1;
  const pageParams = [...params, offset, pageSize];

  // Count, page rows and global summary are independent, so they run together.
  const [countRows, itemRows, summary] = await Promise.all([
    prisma.$queryRawUnsafe<Array<{ total: number }>>(
      `SELECT COUNT(*)::int AS total FROM "Invoice" i ${whereSql}`,
      ...params,
    ),
    prisma.$queryRawUnsafe<Array<{
      id: string;
      invoiceNumber: string;
      customerId: string | null;
      customerName: string;
      customerPhone: string | null;
      customerGstin: string | null;
      invoiceDate: Date;
      dueDate: Date;
      status: InvoiceStatus;
      subtotal: number;
      gstAmount: number;
      totalAmount: number;
      paidAmount: number;
      paymentCount: number;
    }>>(
      `SELECT i.id, i."invoiceNumber", i."customerId", i."customerName", i."customerPhone", i."customerGstin",
        i."invoiceDate", i."dueDate", i.status, i.subtotal, i."gstAmount", i."totalAmount",
        COALESCE((SELECT SUM(p.amount) FROM "InvoicePayment" p WHERE p."invoiceId" = i.id), 0)::float8 AS "paidAmount",
        (SELECT COUNT(*)::int FROM "InvoicePayment" p WHERE p."invoiceId" = i.id) AS "paymentCount"
      FROM "Invoice" i
      ${whereSql}
      ORDER BY i."invoiceDate" DESC, i."createdAt" DESC
      OFFSET $${offsetParam} LIMIT $${limitParam}`,
      ...pageParams,
    ),
    getInvoiceSummary(now),
  ]);
  const total = Number(countRows[0]?.total ?? 0);

  const items: InvoiceListRow[] = itemRows.map((row) => {
    const totalAmount = Number(row.totalAmount);
    const paidAmount = Number(row.paidAmount ?? 0);
    const balance = round2(Math.max(0, totalAmount - paidAmount));
    const stateValue: InvoiceDisplayState =
      row.status === 'CANCELLED'
        ? 'CANCELLED'
        : row.status === 'DRAFT'
          ? 'DRAFT'
          : balance <= 0.004
            ? 'PAID'
            : paidAmount > 0.004
              ? 'PARTIAL'
              : new Date(row.dueDate).getTime() < todayStart.getTime()
                ? 'OVERDUE'
                : 'UNPAID';
    return {
      id: row.id,
      invoiceNumber: row.invoiceNumber,
      customerId: row.customerId,
      customerName: row.customerName,
      customerPhone: row.customerPhone,
      customerGstin: row.customerGstin,
      invoiceDate: new Date(row.invoiceDate),
      dueDate: new Date(row.dueDate),
      status: row.status,
      state: stateValue,
      subtotal: Number(row.subtotal),
      gstAmount: Number(row.gstAmount),
      totalAmount,
      paidAmount,
      balance,
      paymentCount: Number(row.paymentCount ?? 0),
    };
  });

  const totalPages = pageSize > 0 ? Math.ceil(total / pageSize) : 0;
  return { items, summary, total, page, pageSize, totalPages };
}

/** Summary over all invoices in one aggregate round trip. Uses a grouped payment CTE instead of a correlated subquery per invoice. */
export async function getInvoiceSummary(now = new Date()): Promise<InvoiceSummary> {
  const todayStart = new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const nextMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const summaryRows = await prisma.$queryRaw<Array<{
    outstanding: number;
    overdue: number;
    paidThisMonth: number;
    draftCount: number;
  }>>`
    WITH paid AS (
      SELECT "invoiceId", SUM(amount) AS amount FROM "InvoicePayment" GROUP BY "invoiceId"
    )
    SELECT
      COALESCE(SUM(CASE WHEN i.status = 'SENT' THEN GREATEST(0::numeric, i."totalAmount" - COALESCE(paid.amount, 0)) ELSE 0 END), 0)::float8 AS outstanding,
      COALESCE(SUM(CASE WHEN i.status = 'SENT' AND COALESCE(paid.amount, 0) <= 0.004 AND i."dueDate" < ${utcTimestamp(todayStart)}::timestamp THEN i."totalAmount" - COALESCE(paid.amount, 0) ELSE 0 END), 0)::float8 AS overdue,
      COALESCE((SELECT SUM(p.amount) FROM "InvoicePayment" p WHERE p."paidOn" >= ${utcTimestamp(monthStart)}::timestamp AND p."paidOn" < ${utcTimestamp(nextMonthStart)}::timestamp), 0)::float8 AS "paidThisMonth",
      COUNT(*) FILTER (WHERE i.status = 'DRAFT')::int AS "draftCount"
    FROM "Invoice" i
    LEFT JOIN paid ON paid."invoiceId" = i.id
  `;
  const summaryRow = summaryRows[0] ?? { outstanding: 0, overdue: 0, paidThisMonth: 0, draftCount: 0 };
  return {
    outstanding: round2(Number(summaryRow.outstanding ?? 0)),
    overdue: round2(Number(summaryRow.overdue ?? 0)),
    paidThisMonth: round2(Number(summaryRow.paidThisMonth ?? 0)),
    draftCount: Number(summaryRow.draftCount ?? 0),
  };
}

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV for the invoice list. One row per invoice with paid and balance columns for reconciliation. */
export function invoicesToCsv(rows: InvoiceListRow[]): string {
  const header = [
    'Invoice number', 'Customer', 'Phone', 'Customer GSTIN', 'Invoice date', 'Due date',
    'State', 'Subtotal', 'GST', 'Total', 'Paid', 'Balance', 'Payments',
  ];
  const lines = rows.map((row) => [
    row.invoiceNumber,
    row.customerName,
    row.customerPhone ?? '',
    row.customerGstin ?? '',
    dateOnly(row.invoiceDate),
    dateOnly(row.dueDate),
    INVOICE_STATE_LABELS[row.state],
    row.subtotal.toFixed(2),
    row.gstAmount.toFixed(2),
    row.totalAmount.toFixed(2),
    row.paidAmount.toFixed(2),
    row.balance.toFixed(2),
    row.paymentCount,
  ].map(csvCell).join(','));
  return [header.map(csvCell).join(','), ...lines].join('\r\n') + '\r\n';
}
