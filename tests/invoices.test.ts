import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { unlink } from 'fs/promises';
import path from 'path';
import { prisma } from '@/lib/db';
import { backupDir, createBackup, readBackupFile, restoreBackup } from '@/lib/backup';
import {
  cancelInvoice, createInvoice, deleteInvoice, deleteInvoicePayment, getInvoice, invoiceState,
  invoicesToCsv, listInvoices, recordInvoicePayment, sendInvoice, updateInvoice,
} from '@/lib/invoices';
import { expectApiError, resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;

function isoDays(offset: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

const baseItems = [
  { description: 'Cotton shirt', hsnCode: '6205', quantity: 2, unitPrice: 500, gstRate: 5 },
  { description: 'Tailoring service', quantity: 1, unitPrice: 200, gstRate: 18 },
];

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('invoices: create and calculate', () => {
  it('creates a draft invoice with GST totals and a daily number', async () => {
    const invoice = await createInvoice(
      { customerName: 'Ramesh Traders', customerPhone: '9876500000', invoiceDate: isoDays(0), dueDate: isoDays(15), items: baseItems },
      fx.admin,
    );
    expect(invoice.invoiceNumber).toMatch(/^ZB-INV-\d{8}-0001$/);
    expect(Number(invoice.subtotal)).toBe(1200);
    expect(Number(invoice.gstAmount)).toBe(86);
    expect(Number(invoice.totalAmount)).toBe(1286);
    expect(invoice.items).toHaveLength(2);
    expect(Number(invoice.items[0].gstAmount)).toBe(50);
    expect(Number(invoice.items[1].lineTotal)).toBe(236);
    const second = await createInvoice(
      { customerName: 'Second Customer', invoiceDate: isoDays(0), dueDate: isoDays(15), items: [{ description: 'Item', quantity: 1, unitPrice: 100 }] },
      fx.admin,
    );
    expect(second.invoiceNumber).toMatch(/-0002$/);
  });

  it('copies the customer snapshot from an existing customer', async () => {
    const customer = await prisma.customer.create({
      data: { name: 'Priya Sharma', phone: '9876543210', email: 'priya@example.com', addressLine1: '12 MG Road', city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
    });
    const invoice = await createInvoice(
      { customerId: customer.id, invoiceDate: isoDays(0), dueDate: isoDays(7), items: [{ description: 'Flats', quantity: 1, unitPrice: 699, gstRate: 5 }] },
      fx.manager,
    );
    expect(invoice.customerName).toBe('Priya Sharma');
    expect(invoice.customerPhone).toBe('9876543210');
    expect(invoice.billingAddress).toContain('12 MG Road');
    expect(invoice.billingAddress).toContain('Indore, Madhya Pradesh - 452001');
  });

  it('rejects bad input: empty items, bad dates and unknown customer', async () => {
    await expectApiError(
      () => createInvoice({ customerName: 'A', dueDate: isoDays(5), items: [] }, fx.admin),
      'EMPTY_INVOICE', 422,
    );
    await expectApiError(
      () => createInvoice({ customerName: 'A', invoiceDate: isoDays(10), dueDate: isoDays(5), items: baseItems }, fx.admin),
      'INVALID_DUE_DATE', 422,
    );
    await expectApiError(
      () => createInvoice({ customerId: 'missing', dueDate: isoDays(5), items: baseItems }, fx.admin),
      'INVALID_CUSTOMER', 422,
    );
    await expectApiError(
      () => createInvoice({ customerName: 'A', dueDate: isoDays(5), items: [{ description: 'X', quantity: 1, unitPrice: 100, gstRate: 150 }] }, fx.admin),
      'INVALID_GST_RATE', 422,
    );
    expect(await prisma.invoice.count()).toBe(0);
  });
});

describe('invoices: status and edits', () => {
  it('edits only drafts, sends, cancels and deletes drafts', async () => {
    const draft = await createInvoice(
      { customerName: 'Ramesh Traders', invoiceDate: isoDays(0), dueDate: isoDays(10), items: baseItems },
      fx.admin,
    );
    const updated = await updateInvoice(
      draft.id,
      { customerName: 'Ramesh Traders', invoiceDate: isoDays(0), dueDate: isoDays(10), items: [{ description: 'Only item', quantity: 1, unitPrice: 1000, gstRate: 18 }] },
      fx.admin,
    );
    expect(Number(updated.totalAmount)).toBe(1180);

    const sent = await sendInvoice(draft.id, fx.admin);
    expect(sent.status).toBe('SENT');
    await expectApiError(() => sendInvoice(draft.id, fx.admin), 'INVALID_INVOICE_STATUS', 409);
    await expectApiError(
      () => updateInvoice(draft.id, { customerName: 'X', invoiceDate: isoDays(0), dueDate: isoDays(10), items: baseItems }, fx.admin),
      'INVOICE_NOT_DRAFT', 409,
    );
    await expectApiError(() => deleteInvoice(draft.id, fx.admin), 'INVOICE_NOT_DRAFT', 409);

    const cancelled = await cancelInvoice(draft.id, fx.admin);
    expect(cancelled.status).toBe('CANCELLED');
    await expectApiError(() => cancelInvoice(draft.id, fx.admin), 'INVALID_INVOICE_STATUS', 409);

    const draft2 = await createInvoice(
      { customerName: 'Draft Two', invoiceDate: isoDays(0), dueDate: isoDays(10), items: baseItems },
      fx.admin,
    );
    await expectApiError(() => cancelInvoice(draft2.id, fx.admin), 'INVALID_INVOICE_STATUS', 409);
    await deleteInvoice(draft2.id, fx.admin);
    expect(await prisma.invoice.count()).toBe(1);
  });
});

describe('invoices: payments and reconciliation', () => {
  it('records part and full payments, blocks overpayment, and updates states', async () => {
    const invoice = await createInvoice(
      { customerName: 'Ramesh Traders', invoiceDate: isoDays(0), dueDate: isoDays(10), items: baseItems },
      fx.admin,
    );
    await expectApiError(
      () => recordInvoicePayment(invoice.id, { amount: 100 }, fx.admin),
      'INVOICE_NOT_SENT', 409,
    );
    await sendInvoice(invoice.id, fx.admin);

    const partial = await recordInvoicePayment(invoice.id, { amount: 500, method: 'UPI', reference: 'UTR-1', paidOn: isoDays(0) }, fx.admin);
    const partialState = invoiceState(partial);
    expect(partialState.state).toBe('PARTIAL');
    expect(partialState.paidAmount).toBe(500);
    expect(partialState.balance).toBe(786);

    await expectApiError(
      () => recordInvoicePayment(invoice.id, { amount: 1000 }, fx.admin),
      'OVERPAYMENT', 422,
    );
    const paid = await recordInvoicePayment(invoice.id, { amount: 786, method: 'Cash' }, fx.admin);
    expect(invoiceState(paid).state).toBe('PAID');
    expect(invoiceState(paid).balance).toBe(0);
    await expectApiError(
      () => recordInvoicePayment(invoice.id, { amount: 1 }, fx.admin),
      'INVOICE_PAID', 409,
    );
    await expectApiError(() => cancelInvoice(invoice.id, fx.admin), 'INVOICE_HAS_PAYMENTS', 409);

    const paymentId = paid.payments.find((p) => Number(p.amount) === 786)!.id;
    await deleteInvoicePayment(paymentId, fx.admin);
    const afterDelete = await getInvoice(invoice.id);
    expect(afterDelete).not.toBeNull();
    expect(invoiceState(afterDelete!).state).toBe('PARTIAL');
    expect(invoiceState(afterDelete!).balance).toBe(786);
    await expectApiError(
      () => recordInvoicePayment(invoice.id, { amount: 0 }, fx.admin),
      'INVALID_AMOUNT', 422,
    );
  });

  it('lists invoices with derived overdue state, filters, summary and CSV', async () => {
    const overdue = await createInvoice(
      { customerName: 'Old Customer, LLP', invoiceDate: isoDays(-20), dueDate: isoDays(-5), items: [{ description: 'Goods', quantity: 1, unitPrice: 1000, gstRate: 0 }] },
      fx.admin,
    );
    await sendInvoice(overdue.id, fx.admin);
    const open = await createInvoice(
      { customerName: 'Fresh Customer', invoiceDate: isoDays(0), dueDate: isoDays(10), items: [{ description: 'Goods', quantity: 1, unitPrice: 500, gstRate: 0 }] },
      fx.admin,
    );
    await sendInvoice(open.id, fx.admin);
    await recordInvoicePayment(open.id, { amount: 200 }, fx.admin);
    const draft = await createInvoice(
      { customerName: 'Draft Customer', invoiceDate: isoDays(0), dueDate: isoDays(3), items: [{ description: 'Goods', quantity: 1, unitPrice: 300, gstRate: 0 }] },
      fx.admin,
    );

    const all = await listInvoices();
    expect(all.items).toHaveLength(3);
    expect(all.summary.outstanding).toBe(1300);
    expect(all.summary.overdue).toBe(1000);
    expect(all.summary.paidThisMonth).toBe(200);
    expect(all.summary.draftCount).toBe(1);
    expect(all.items.find((r) => r.id === overdue.id)?.state).toBe('OVERDUE');
    expect(all.items.find((r) => r.id === open.id)?.state).toBe('PARTIAL');
    expect(all.items.find((r) => r.id === draft.id)?.state).toBe('DRAFT');

    const overdueOnly = await listInvoices({ state: 'OVERDUE' });
    expect(overdueOnly.items.map((r) => r.id)).toEqual([overdue.id]);
    const search = await listInvoices({ search: 'fresh' });
    expect(search.items.map((r) => r.id)).toEqual([open.id]);

    const csv = invoicesToCsv(all.items);
    expect(csv.split('\r\n')[0]).toContain('Invoice number,Customer');
    expect(csv).toContain('"Old Customer, LLP"');
    expect(csv).toContain('Overdue');
    expect(csv).toContain('1000.00');
  });

  it('includes invoices, items and payments in a backup and restores them', async () => {
    const invoice = await createInvoice(
      { customerName: 'Backup Customer', invoiceDate: isoDays(0), dueDate: isoDays(10), items: baseItems },
      fx.admin,
    );
    await sendInvoice(invoice.id, fx.admin);
    await recordInvoicePayment(invoice.id, { amount: 100, method: 'Cash' }, fx.admin);

    const info = await createBackup();
    try {
      await prisma.invoice.deleteMany();
      expect(await prisma.invoice.count()).toBe(0);
      const result = await restoreBackup(await readBackupFile(info.fileName));
      expect(result.rows).toBe(info.rows);
      const restored = await getInvoice(invoice.id);
      expect(restored?.invoiceNumber).toBe(invoice.invoiceNumber);
      expect(restored?.items).toHaveLength(baseItems.length);
      expect(restored?.payments).toHaveLength(1);
    } finally {
      await unlink(path.join(backupDir(), info.fileName)).catch(() => undefined);
    }
  });
});
