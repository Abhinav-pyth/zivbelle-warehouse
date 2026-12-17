import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { serialize } from '@/lib/utils';
import { AccountsClient } from './accounts-client';

export const metadata: Metadata = { title: 'Accounts' };
export const dynamic = 'force-dynamic';

export default async function AccountsPage() {
  const user = await requirePageUser('reports.financial');
  const [investments, expenses, partners, bankAccounts, bankTransfers, purchases, salesMoney, codSettlements, recurringExpenses] = await Promise.all([
    prisma.investment.findMany({
      orderBy: { investedOn: 'desc' },
      include: { partner: { select: { id: true, name: true } }, bankAccount: { select: { id: true, bankName: true } } },
    }),
    prisma.expense.findMany({
      orderBy: { spentOn: 'desc' },
      include: {
        bankAccount: { select: { id: true, bankName: true } },
        purchase: { select: { id: true, purchaseNumber: true, supplier: { select: { name: true } } } },
        manufacturer: { select: { id: true, name: true } },
      },
    }),
    prisma.partner.findMany({ orderBy: { name: 'asc' } }),
    prisma.bankAccount.findMany({ orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] }),
    prisma.bankTransfer.findMany({
      orderBy: { transferredOn: 'desc' },
      include: { fromBankAccount: { select: { bankName: true } }, toBankAccount: { select: { bankName: true } } },
    }),
    prisma.purchase.findMany({
      orderBy: { purchaseDate: 'desc' },
      take: 200,
      select: { id: true, purchaseNumber: true, purchaseDate: true, totalAmount: true, supplier: { select: { name: true } }, expense: { select: { id: true, amount: true } } },
    }),
    prisma.orderMoney.findMany({
      orderBy: { occurredOn: 'desc' },
      include: {
        bankAccount: { select: { id: true, bankName: true } },
        order: { select: { id: true, orderNumber: true, customer: { select: { name: true } } } },
      },
    }),
    prisma.codSettlement.findMany({ orderBy: { collectedOn: 'desc' } }),
    prisma.recurringExpense.findMany({ orderBy: [{ isActive: 'desc' }, { nextRunOn: 'asc' }] }),
  ]);

  const initial = {
    investments: investments.map((i) => ({
      id: i.id,
      partnerId: i.partnerId,
      partnerName: i.partnerName,
      kind: i.kind,
      amount: Number(i.amount),
      transactionId: i.transactionId,
      bankAccountId: i.bankAccountId,
      bankAccountName: i.bankAccount?.bankName ?? null,
      investedOn: i.investedOn,
      notes: i.notes,
    })),
    expenses: expenses.map((e) => ({
      id: e.id,
      category: e.category,
      description: e.description,
      amount: Number(e.amount),
      transactionId: e.transactionId,
      bankAccountId: e.bankAccountId,
      bankAccountName: e.bankAccount?.bankName ?? null,
      purchaseId: e.purchaseId,
      purchaseNumber: e.purchase?.purchaseNumber ?? null,
      purchaseSupplier: e.purchase?.supplier.name ?? null,
      manufacturerId: e.manufacturerId,
      manufacturerName: e.manufacturer?.name ?? null,
      receiptUrl: e.receiptUrl,
      receiptName: e.receiptName,
      spentOn: e.spentOn,
      paidBy: e.paidBy,
      notes: e.notes,
    })),
    partners,
    bankAccounts: bankAccounts.map((b) => ({ ...b, openingBalance: Number(b.openingBalance) })),
    bankTransfers: bankTransfers.map((t) => ({
      id: t.id,
      fromBankAccountId: t.fromBankAccountId,
      fromBankAccountName: t.fromBankAccount.bankName,
      toBankAccountId: t.toBankAccountId,
      toBankAccountName: t.toBankAccount.bankName,
      amount: Number(t.amount),
      transferredOn: t.transferredOn,
      transactionId: t.transactionId,
      notes: t.notes,
    })),
    purchases: purchases.map((p) => ({
      id: p.id,
      purchaseNumber: p.purchaseNumber,
      purchaseDate: p.purchaseDate,
      totalAmount: Number(p.totalAmount),
      supplierName: p.supplier.name,
      expenseId: p.expense?.id ?? null,
      paidAmount: Number(p.expense?.amount ?? 0),
    })),
    sales: salesMoney.map((m) => ({
      id: m.id,
      orderId: m.orderId,
      orderNumber: m.order.orderNumber,
      customerName: m.order.customer.name,
      kind: m.kind,
      amount: Number(m.amount),
      transactionId: m.transactionId,
      bankAccountId: m.bankAccountId,
      bankAccountName: m.bankAccount?.bankName ?? null,
      occurredOn: m.occurredOn,
      notes: m.notes,
    })),
    cod: codSettlements.map((c) => ({
      id: c.id, courier: c.courier, awbNumber: c.awbNumber, orderNumber: c.orderNumber,
      collectedAmount: Number(c.collectedAmount), settledAmount: Number(c.settledAmount),
      collectedOn: c.collectedOn, settledOn: c.settledOn, bankAccountId: c.bankAccountId, transactionId: c.transactionId, notes: c.notes,
    })),
    recurring: recurringExpenses.map((r) => ({
      id: r.id, category: r.category, description: r.description, amount: Number(r.amount), bankAccountId: r.bankAccountId,
      paidBy: r.paidBy, dayOfMonth: r.dayOfMonth, nextRunOn: r.nextRunOn, lastRunOn: r.lastRunOn, isActive: r.isActive, notes: r.notes,
    })),
  };

  return <AccountsClient initial={serialize(initial)} canWrite={can(user.role, 'reports.financial')} />;
}
