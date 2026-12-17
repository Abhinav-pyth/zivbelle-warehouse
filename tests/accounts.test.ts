import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { unlink } from 'fs/promises';
import path from 'path';
import { prisma } from '@/lib/db';
import { backupDir, createBackup, readBackupFile, restoreBackup } from '@/lib/backup';
import { createPurchase } from '@/lib/purchases';
import { createBankTransfer, createOrderMoney } from '@/lib/accounts';
import { bankAccountBalance, codSummary, partnerLedger, salesMoneySummary } from '@/lib/account-math';
import { createCodSettlement, createRecurringExpense, parseStatementCsv, postDueRecurringExpenses, recordPurchasePayment, settleCodSettlement } from '@/lib/accounts-extra';
import { createTestProduct, expectApiError, placeOrder, resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('accounts: purchase expense link', () => {
  it('records a linked STOCK expense when recordExpense is true', async () => {
    const product = await createTestProduct(fx, { designCode: '901', variants: [{ colour: 'Black', size: 'UK 5', openingStock: 0 }] });
    const sku = product.variants[0].sku;
    const supplier = await prisma.supplier.create({ data: { name: 'Test Supplier' } });
    const bank = await prisma.bankAccount.create({ data: { accountHolder: 'Test Co', bankName: 'HDFC', accountNumber: '123456', ifsc: 'HDFC0000001' } });
    const purchase = await createPurchase(
      {
        supplierId: supplier.id, invoiceNumber: 'INV-9', purchaseDate: '2026-12-01',
        items: [{ sku, quantity: 3, unitCost: 100 }],
        recordExpense: true, bankAccountId: bank.id, paidBy: 'Abhinav', expenseTransactionId: 'TXN-1',
      },
      fx.admin,
    );
    const expense = await prisma.expense.findFirstOrThrow({ where: { purchaseId: purchase.id } });
    expect(expense.category).toBe('STOCK');
    expect(Number(expense.amount)).toBe(300);
    expect(expense.bankAccountId).toBe(bank.id);
    expect(expense.transactionId).toBe('TXN-1');
    expect(expense.paidBy).toBe('Abhinav');
    expect(expense.description).toContain(purchase.purchaseNumber);
    expect(await prisma.expense.count()).toBe(1);
  });

  it('rolls back the purchase when the expense bank account is invalid', async () => {
    const product = await createTestProduct(fx, { designCode: '902', variants: [{ colour: 'Black', size: 'UK 5', openingStock: 0 }] });
    const sku = product.variants[0].sku;
    const supplier = await prisma.supplier.create({ data: { name: 'Test Supplier' } });
    await expectApiError(
      () => createPurchase(
        { supplierId: supplier.id, items: [{ sku, quantity: 1, unitCost: 100 }], recordExpense: true, bankAccountId: 'missing-bank' },
        fx.admin,
      ),
      'INVALID_BANK_ACCOUNT', 422,
    );
    expect(await prisma.purchase.count()).toBe(0);
    expect(await prisma.expense.count()).toBe(0);
  });
});

describe('accounts: bank transfers', () => {
  it('rejects a transfer to the same account and an unknown account', async () => {
    const bank = await prisma.bankAccount.create({ data: { accountHolder: 'Test Co', bankName: 'HDFC', accountNumber: '123456', ifsc: 'HDFC0000001' } });
    await expectApiError(
      () => createBankTransfer({ fromBankAccountId: bank.id, toBankAccountId: bank.id, amount: 100 }, fx.admin),
      'SAME_ACCOUNT', 422,
    );
    await expectApiError(
      () => createBankTransfer({ fromBankAccountId: bank.id, toBankAccountId: 'missing', amount: 100 }, fx.admin),
      'INVALID_ACCOUNT', 422,
    );
    const bank2 = await prisma.bankAccount.create({ data: { accountHolder: 'Test Co', bankName: 'ICICI', accountNumber: '654321', ifsc: 'ICIC0000002' } });
    await expectApiError(
      () => createBankTransfer({ fromBankAccountId: bank.id, toBankAccountId: bank2.id, amount: 0 }, fx.admin),
      'INVALID_AMOUNT', 422,
    );
  });

  it('records a transfer and moves money out of one account and into the other', async () => {
    const a = await prisma.bankAccount.create({ data: { accountHolder: 'Test Co', bankName: 'HDFC', accountNumber: '1111', ifsc: 'HDFC0000001', openingBalance: 1000 } });
    const b = await prisma.bankAccount.create({ data: { accountHolder: 'Test Co', bankName: 'ICICI', accountNumber: '2222', ifsc: 'ICIC0000002', openingBalance: 500 } });
    const transfer = await createBankTransfer({ fromBankAccountId: a.id, toBankAccountId: b.id, amount: 300, transactionId: 'TRX-1' }, fx.admin);
    expect(Number(transfer.amount)).toBe(300);

    const investments: { kind: string; amount: number; bankAccountId: string | null }[] = [{ kind: 'INVESTMENT', amount: 200, bankAccountId: a.id }];
    const expenses: { amount: number; bankAccountId: string | null }[] = [{ amount: 50, bankAccountId: b.id }];
    const transfers = [{ fromBankAccountId: a.id, toBankAccountId: b.id, amount: 300 }];
    expect(bankAccountBalance({ openingBalance: 1000, accountId: a.id, investments, expenses, transfers })).toEqual({ openingBalance: 1000, moneyIn: 200, moneyOut: 300, balance: 900 });
    expect(bankAccountBalance({ openingBalance: 500, accountId: b.id, investments, expenses, transfers })).toEqual({ openingBalance: 500, moneyIn: 300, moneyOut: 50, balance: 750 });
  });
});

describe('accounts: sales money on orders', () => {
  it('records order income, courier fee and refund and updates the linked bank balance', async () => {
    const product = await createTestProduct(fx, { designCode: '903', variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }] });
    const order = await placeOrder(fx, { items: [{ sku: product.variants[0].sku, quantity: 1 }] });
    expect(Number(order.totalAmount)).toBe(799);
    const bank = await prisma.bankAccount.create({ data: { accountHolder: 'Test Co', bankName: 'HDFC', accountNumber: '123456', ifsc: 'HDFC0000001', openingBalance: 1000 } });
    await createOrderMoney(order.id, { kind: 'INCOME', amount: Number(order.totalAmount), bankAccountId: bank.id, transactionId: 'IN-1' }, fx.admin);
    await createOrderMoney(order.id, { kind: 'COURIER_FEE', amount: 65, bankAccountId: bank.id, transactionId: 'CF-1' }, fx.admin);
    await createOrderMoney(order.id, { kind: 'REFUND', amount: 200, bankAccountId: bank.id }, fx.admin);
    const rows = await prisma.orderMoney.findMany({ where: { orderId: order.id } });
    const sales = rows.map((r) => ({ kind: r.kind, amount: Number(r.amount), bankAccountId: r.bankAccountId }));
    expect(bankAccountBalance({ openingBalance: 1000, accountId: bank.id, investments: [], expenses: [], transfers: [], sales })).toEqual({ openingBalance: 1000, moneyIn: 799, moneyOut: 265, balance: 1534 });
    expect(salesMoneySummary(sales)).toEqual({ income: 799, courierFees: 65, refunds: 200, net: 534 });
  });

  it('rejects a second income, an invalid bank, an unknown order and a zero amount', async () => {
    const product = await createTestProduct(fx, { designCode: '904', variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }] });
    const order = await placeOrder(fx, { items: [{ sku: product.variants[0].sku, quantity: 1 }] });
    const bank = await prisma.bankAccount.create({ data: { accountHolder: 'Test Co', bankName: 'HDFC', accountNumber: '123456', ifsc: 'HDFC0000001' } });
    await createOrderMoney(order.id, { kind: 'INCOME', amount: 100, bankAccountId: bank.id }, fx.admin);
    await expectApiError(() => createOrderMoney(order.id, { kind: 'INCOME', amount: 100 }, fx.admin), 'INCOME_EXISTS', 409);
    await expectApiError(() => createOrderMoney(order.id, { kind: 'COURIER_FEE', amount: 50, bankAccountId: 'missing' }, fx.admin), 'INVALID_BANK_ACCOUNT', 422);
    await expectApiError(() => createOrderMoney('missing-order', { kind: 'REFUND', amount: 50 }, fx.admin), 'ORDER_NOT_FOUND', 404);
    await expectApiError(() => createOrderMoney(order.id, { kind: 'REFUND', amount: 0 }, fx.admin), 'INVALID_AMOUNT', 422);
    expect(await prisma.orderMoney.count()).toBe(1);
  });
});

describe('accounts: supplier payments, COD, recurring and duplicate txn', () => {
  it('records part payments on a purchase and blocks overpayment', async () => {
    const product = await createTestProduct(fx, { designCode: '905', variants: [{ colour: 'Black', size: 'UK 5', openingStock: 0 }] });
    const supplier = await prisma.supplier.create({ data: { name: 'Test Supplier' } });
    const bank = await prisma.bankAccount.create({ data: { accountHolder: 'Test Co', bankName: 'HDFC', accountNumber: '123456', ifsc: 'HDFC0000001' } });
    const purchase = await createPurchase({ supplierId: supplier.id, items: [{ sku: product.variants[0].sku, quantity: 3, unitCost: 100 }] }, fx.admin);
    await recordPurchasePayment(purchase.id, { amount: 100, bankAccountId: bank.id, transactionId: 'PAY-1' }, fx.admin);
    await recordPurchasePayment(purchase.id, { amount: 200, bankAccountId: bank.id, transactionId: 'PAY-2' }, fx.admin);
    const expense = await prisma.expense.findFirstOrThrow({ where: { purchaseId: purchase.id } });
    expect(Number(expense.amount)).toBe(300);
    expect(expense.category).toBe('STOCK');
    expect(await prisma.expense.count()).toBe(1);
    await expectApiError(() => recordPurchasePayment(purchase.id, { amount: 1 }, fx.admin), 'PURCHASE_PAID', 409);
  });

  it('tracks COD pending and settles it to the bank', async () => {
    const bank = await prisma.bankAccount.create({ data: { accountHolder: 'Test Co', bankName: 'HDFC', accountNumber: '123456', ifsc: 'HDFC0000001' } });
    const cod = await createCodSettlement({ courier: 'Delhivery', collectedAmount: 1000, settledAmount: 400, bankAccountId: bank.id, settledOn: '2026-12-01' }, fx.admin);
    expect(codSummary([{ courier: 'Delhivery', collectedAmount: 1000, settledAmount: 400 }])[0].pending).toBe(600);
    await settleCodSettlement(cod.id, { amount: 600, bankAccountId: bank.id, transactionId: 'SET-1' }, fx.admin);
    const after = await prisma.codSettlement.findUniqueOrThrow({ where: { id: cod.id } });
    expect(Number(after.settledAmount)).toBe(1000);
    await expectApiError(() => settleCodSettlement(cod.id, { amount: 50 }, fx.admin), 'OVER_SETTLEMENT', 422);
  });

  it('posts due recurring expenses once and moves the next run date', async () => {
    const rule = await createRecurringExpense({ category: 'OFFICE', description: 'Shop rent', amount: 5000, dayOfMonth: 5 }, fx.admin);
    await prisma.recurringExpense.update({ where: { id: rule.id }, data: { nextRunOn: new Date(Date.now() - 86400000) } });
    const first = await postDueRecurringExpenses(fx.admin);
    expect(first.posted).toBe(1);
    expect(await prisma.expense.count()).toBe(1);
    const second = await postDueRecurringExpenses(fx.admin);
    expect(second.posted).toBe(0);
    expect(await prisma.expense.count()).toBe(1);
  });

  it('rejects a transaction ID already used by another money record', async () => {
    const product = await createTestProduct(fx, { designCode: '906', variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }] });
    const order = await placeOrder(fx, { items: [{ sku: product.variants[0].sku, quantity: 1 }] });
    await prisma.expense.create({ data: { category: 'OFFICE', description: 'Chair', amount: 500, transactionId: 'TXN-DUP-1' } });
    await expectApiError(() => createOrderMoney(order.id, { kind: 'INCOME', amount: 100, transactionId: 'TXN-DUP-1' }, fx.admin), 'DUPLICATE_TRANSACTION_ID', 409);
  });

  it('parses bank statement CSV rows', () => {
    const lines = parseStatementCsv('date,description,amount,txn id\n2026-12-01,UPI sale,799,UTR1\n2026-12-02,Courier fee,-65,\nnot a row\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toEqual({ date: '2026-12-01', description: 'UPI sale', amount: 799, transactionId: 'UTR1' });
    expect(lines[1].amount).toBe(-65);
  });
});

describe('accounts: backup and restore', () => {
  it('creates a backup file and restores deleted rows from it', async () => {
    await prisma.bankAccount.create({ data: { accountHolder: 'Test Co', bankName: 'HDFC', accountNumber: '999888', ifsc: 'HDFC0000001' } });
    const info = await createBackup();
    expect(info.rows).toBeGreaterThan(0);
    await prisma.bankAccount.deleteMany();
    const raw = await readBackupFile(info.fileName);
    const result = await restoreBackup(raw);
    expect(result.rows).toBe(info.rows);
    expect(await prisma.bankAccount.count()).toBe(1);
    await unlink(path.join(backupDir(), info.fileName));
  });
});

describe('accounts: partner ledger math', () => {
  it('computes invested, returned, profit share and net capital per partner', () => {
    const rows = partnerLedger([
      { partnerName: 'Abhinav', kind: 'INVESTMENT', amount: 1000 },
      { partnerName: 'Abhinav', kind: 'INVESTMENT', amount: 500 },
      { partnerName: 'Abhinav', kind: 'RETURN', amount: 300 },
      { partnerName: 'Abhinav', kind: 'PROFIT_SHARE', amount: 100 },
      { partnerName: 'Neha', kind: 'INVESTMENT', amount: 800 },
    ]);
    expect(rows[0]).toEqual({ partnerName: 'Abhinav', invested: 1500, returned: 300, profitShare: 100, netCapital: 1200 });
    expect(rows[1]).toEqual({ partnerName: 'Neha', invested: 800, returned: 0, profitShare: 0, netCapital: 800 });
  });
});
