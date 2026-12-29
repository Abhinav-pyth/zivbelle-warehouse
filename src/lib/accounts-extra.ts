import { prisma } from './db';
import { ApiError } from './http';
import type { SessionUser } from './auth';
import { EXPENSE_CATEGORIES } from './account-math';

/** Rejects a transaction ID that is already used by another money record. */
export async function assertUniqueTxn(txnId: string | null | undefined, exclude: { expenseId?: string; investmentId?: string; orderMoneyId?: string; transferId?: string } = {}) {
  const id = txnId?.trim();
  if (!id) return;
  const [expense, investment, orderMoney, transfer, cod] = await Promise.all([
    prisma.expense.count({ where: { transactionId: id, ...(exclude.expenseId ? { id: { not: exclude.expenseId } } : {}) } }),
    prisma.investment.count({ where: { transactionId: id, ...(exclude.investmentId ? { id: { not: exclude.investmentId } } : {}) } }),
    prisma.orderMoney.count({ where: { transactionId: id, ...(exclude.orderMoneyId ? { id: { not: exclude.orderMoneyId } } : {}) } }),
    prisma.bankTransfer.count({ where: { transactionId: id, ...(exclude.transferId ? { id: { not: exclude.transferId } } : {}) } }),
    prisma.codSettlement.count({ where: { transactionId: id } }),
  ]);
  if (expense + investment + orderMoney + transfer + cod > 0) {
    throw new ApiError(409, `Transaction ID ${id} is already used by another money entry. Check for a double entry.`, 'DUPLICATE_TRANSACTION_ID');
  }
}

// ---------------------------------------------------------------------------
// Supplier payments: a purchase is paid through its linked STOCK expense.
// ---------------------------------------------------------------------------

export interface PurchasePaymentInput {
  amount: number;
  bankAccountId?: string | null;
  transactionId?: string | null;
  paidOn?: string | null;
  paidBy?: string | null;
  notes?: string | null;
}

/** Add a payment to a purchase. Creates the linked STOCK expense, or tops it up for a part payment. */
export async function recordPurchasePayment(purchaseId: string, input: PurchasePaymentInput, user: SessionUser) {
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) {
    throw new ApiError(422, 'Payment amount must be more than zero.', 'INVALID_AMOUNT');
  }
  const paidOn = input.paidOn ? new Date(input.paidOn) : new Date();
  if (Number.isNaN(paidOn.getTime())) throw new ApiError(422, 'Date is invalid.', 'INVALID_DATE');
  await assertUniqueTxn(input.transactionId);
  return prisma.$transaction(async (tx) => {
    const purchase = await tx.purchase.findUnique({
      where: { id: purchaseId },
      include: { expense: true, supplier: { select: { name: true } } },
    });
    if (!purchase) throw new ApiError(404, 'Purchase not found.', 'PURCHASE_NOT_FOUND');
    if (purchase.cancelledAt) throw new ApiError(409, `Purchase ${purchase.purchaseNumber} is cancelled. Payments cannot be recorded.`, 'PURCHASE_CANCELLED');
    if (input.bankAccountId) {
      const bank = await tx.bankAccount.findUnique({ where: { id: input.bankAccountId }, select: { id: true } });
      if (!bank) throw new ApiError(422, 'Select a valid bank account.', 'INVALID_BANK_ACCOUNT');
    }
    const total = Number(purchase.totalAmount);
    const paid = purchase.expense ? Number(purchase.expense.amount) : 0;
    const due = Math.round((total - paid) * 100) / 100;
    if (due <= 0) throw new ApiError(409, `Purchase ${purchase.purchaseNumber} is already fully paid.`, 'PURCHASE_PAID');
    if (amount > due + 0.005) {
      throw new ApiError(422, `Payment is more than the balance due (Rs. ${due.toFixed(2)}).`, 'OVERPAYMENT');
    }
    if (purchase.expense) {
      return tx.expense.update({
        where: { id: purchase.expense.id },
        data: {
          amount: { increment: amount },
          ...(input.bankAccountId !== undefined ? { bankAccountId: input.bankAccountId || null } : {}),
          ...(input.transactionId ? { transactionId: input.transactionId.trim() } : {}),
          ...(input.paidBy !== undefined ? { paidBy: input.paidBy || null } : {}),
        },
      });
    }
    return tx.expense.create({
      data: {
        category: 'STOCK',
        description: `Stock purchase ${purchase.purchaseNumber} from ${purchase.supplier.name}`,
        amount,
        purchaseId: purchase.id,
        bankAccountId: input.bankAccountId || null,
        transactionId: input.transactionId?.trim() || null,
        spentOn: paidOn,
        paidBy: input.paidBy?.trim() || null,
        notes: input.notes?.trim() || null,
        createdById: user.id,
      },
    });
  });
}

// ---------------------------------------------------------------------------
// COD settlements
// ---------------------------------------------------------------------------

export interface CodInput {
  courier: string;
  awbNumber?: string | null;
  orderNumber?: string | null;
  collectedAmount: number;
  settledAmount?: number;
  collectedOn?: string | null;
  settledOn?: string | null;
  bankAccountId?: string | null;
  transactionId?: string | null;
  notes?: string | null;
}

function money2(n: number) {
  return Math.round(n * 100) / 100;
}

export async function createCodSettlement(input: CodInput, user: SessionUser) {
  const courier = input.courier?.trim();
  if (!courier || courier.length < 2) throw new ApiError(422, 'Enter the courier name.', 'COURIER_REQUIRED');
  const collected = Number(input.collectedAmount);
  const settled = Number(input.settledAmount ?? 0);
  if (!Number.isFinite(collected) || collected <= 0 || collected > 100_000_000) {
    throw new ApiError(422, 'Collected amount must be more than zero.', 'INVALID_AMOUNT');
  }
  if (!Number.isFinite(settled) || settled < 0) throw new ApiError(422, 'Settled amount cannot be negative.', 'INVALID_AMOUNT');
  if (settled > collected + 0.005) throw new ApiError(422, 'Settled amount cannot be more than the collected amount.', 'OVER_SETTLEMENT');
  const collectedOn = input.collectedOn ? new Date(input.collectedOn) : new Date();
  if (Number.isNaN(collectedOn.getTime())) throw new ApiError(422, 'Date is invalid.', 'INVALID_DATE');
  const settledOn = input.settledOn ? new Date(input.settledOn) : settled > 0 ? new Date() : null;
  if (settledOn && Number.isNaN(settledOn.getTime())) throw new ApiError(422, 'Settlement date is invalid.', 'INVALID_DATE');
  if (input.bankAccountId) {
    const bank = await prisma.bankAccount.findUnique({ where: { id: input.bankAccountId }, select: { id: true } });
    if (!bank) throw new ApiError(422, 'Select a valid bank account.', 'INVALID_BANK_ACCOUNT');
  }
  await assertUniqueTxn(input.transactionId);
  return prisma.codSettlement.create({
    data: {
      courier,
      awbNumber: input.awbNumber?.trim() || null,
      orderNumber: input.orderNumber?.trim() || null,
      collectedAmount: collected,
      settledAmount: settled,
      collectedOn,
      settledOn,
      bankAccountId: settled > 0 ? input.bankAccountId || null : null,
      transactionId: input.transactionId?.trim() || null,
      notes: input.notes?.trim() || null,
      createdById: user.id,
    },
  });
}

/** Add a courier settlement payment to a COD record. */
export async function settleCodSettlement(id: string, input: { amount: number; bankAccountId?: string | null; transactionId?: string | null; settledOn?: string | null }, _user: SessionUser) {
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new ApiError(422, 'Settlement amount must be more than zero.', 'INVALID_AMOUNT');
  const settledOn = input.settledOn ? new Date(input.settledOn) : new Date();
  if (Number.isNaN(settledOn.getTime())) throw new ApiError(422, 'Date is invalid.', 'INVALID_DATE');
  if (input.bankAccountId) {
    const bank = await prisma.bankAccount.findUnique({ where: { id: input.bankAccountId }, select: { id: true } });
    if (!bank) throw new ApiError(422, 'Select a valid bank account.', 'INVALID_BANK_ACCOUNT');
  }
  await assertUniqueTxn(input.transactionId);
  const existing = await prisma.codSettlement.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, 'COD record not found.', 'NOT_FOUND');
  const pending = money2(Number(existing.collectedAmount) - Number(existing.settledAmount));
  if (amount > pending + 0.005) throw new ApiError(422, `Settlement is more than the pending amount (Rs. ${pending.toFixed(2)}).`, 'OVER_SETTLEMENT');
  return prisma.codSettlement.update({
    where: { id },
    data: {
      settledAmount: { increment: amount },
      bankAccountId: input.bankAccountId || existing.bankAccountId,
      transactionId: input.transactionId?.trim() || existing.transactionId,
      settledOn,
    },
  });
}

export async function deleteCodSettlement(id: string) {
  const existing = await prisma.codSettlement.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw new ApiError(404, 'COD record not found.', 'NOT_FOUND');
  await prisma.codSettlement.delete({ where: { id } });
}

// ---------------------------------------------------------------------------
// Recurring expenses
// ---------------------------------------------------------------------------

/** First run date for a monthly rule: this month if the day is not past, else next month. */
export function firstRunDate(dayOfMonth: number, today = new Date()) {
  const day = Math.min(28, Math.max(1, Math.trunc(dayOfMonth)));
  const d = new Date(today.getFullYear(), today.getMonth(), day, 12, 0, 0);
  if (d.getDate() < today.getDate()) d.setMonth(d.getMonth() + 1);
  return d;
}

function addMonth(d: Date) {
  const next = new Date(d);
  next.setMonth(next.getMonth() + 1);
  return next;
}

export interface RecurringInput {
  category: string;
  description: string;
  amount: number;
  bankAccountId?: string | null;
  paidBy?: string | null;
  dayOfMonth: number;
  notes?: string | null;
}

export async function createRecurringExpense(input: RecurringInput, user: SessionUser) {
  if (!(EXPENSE_CATEGORIES as readonly string[]).includes(input.category)) throw new ApiError(422, 'Select a valid expense category.', 'INVALID_CATEGORY');
  const description = input.description?.trim();
  if (!description || description.length < 2) throw new ApiError(422, 'Enter a description.', 'DESCRIPTION_REQUIRED');
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) throw new ApiError(422, 'Amount must be more than zero.', 'INVALID_AMOUNT');
  const dayOfMonth = Math.trunc(Number(input.dayOfMonth));
  if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 28) throw new ApiError(422, 'Day of month must be between 1 and 28.', 'INVALID_DAY');
  if (input.bankAccountId) {
    const bank = await prisma.bankAccount.findUnique({ where: { id: input.bankAccountId }, select: { id: true } });
    if (!bank) throw new ApiError(422, 'Select a valid bank account.', 'INVALID_BANK_ACCOUNT');
  }
  return prisma.recurringExpense.create({
    data: {
      category: input.category,
      description,
      amount,
      bankAccountId: input.bankAccountId || null,
      paidBy: input.paidBy?.trim() || null,
      dayOfMonth,
      nextRunOn: firstRunDate(dayOfMonth),
      notes: input.notes?.trim() || null,
      createdById: user.id,
    },
  });
}

/** Post all due recurring rules as normal expenses and move each next run date forward. */
export async function postDueRecurringExpenses(user: SessionUser) {
  const today = new Date();
  return prisma.$transaction(async (tx) => {
    const due = await tx.recurringExpense.findMany({ where: { isActive: true, nextRunOn: { lte: today } }, orderBy: { nextRunOn: 'asc' } });
    let posted = 0;
    for (const rule of due) {
      let next = new Date(rule.nextRunOn);
      let guard = 0;
      while (next <= today && guard < 24) {
        await tx.expense.create({
          data: {
            category: rule.category,
            description: rule.description,
            amount: rule.amount,
            bankAccountId: rule.bankAccountId,
            spentOn: next,
            paidBy: rule.paidBy,
            notes: rule.notes ? `${rule.notes} (recurring)` : 'Recurring expense',
            createdById: user.id,
          },
        });
        posted += 1;
        next = addMonth(next);
        guard += 1;
      }
      await tx.recurringExpense.update({ where: { id: rule.id }, data: { nextRunOn: next, lastRunOn: new Date() } });
    }
    return { posted, rules: due.length };
  });
}

export async function deleteRecurringExpense(id: string) {
  const existing = await prisma.recurringExpense.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw new ApiError(404, 'Recurring expense not found.', 'NOT_FOUND');
  await prisma.recurringExpense.delete({ where: { id } });
}

// ---------------------------------------------------------------------------
// Bank statement check: compare a CSV statement with money records.
// ---------------------------------------------------------------------------

export interface StatementLine {
  date: string;
  description: string;
  amount: number;
  transactionId: string | null;
}

export interface StatementCheckResult {
  lines: number;
  matched: number;
  unmatched: { date: string; description: string; amount: number; transactionId: string | null }[];
}

function parseCsvLine(line: string) {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') { cur += '"'; i += 1; } else quoted = !quoted;
    } else if (ch === ',' && !quoted) {
      out.push(cur.trim()); cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/** Parse statement CSV rows: date, description, amount (credit positive, debit negative), optional txn id. */
export function parseStatementCsv(text: string): StatementLine[] {
  const lines: StatementLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const cols = parseCsvLine(raw);
    const date = cols[0] ?? '';
    if (!/^\d{4}-\d{2}-\d{2}/.test(date) && !/^\d{2}[/-]\d{2}[/-]\d{4}/.test(date)) continue;
    const amount = Number((cols[2] ?? '').replace(/[^0-9.-]/g, ''));
    if (!Number.isFinite(amount) || amount === 0) continue;
    lines.push({ date, description: cols[1] ?? '', amount, transactionId: cols[3]?.trim() || null });
  }
  return lines;
}

function parseDateLoose(value: string) {
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return new Date(value);
  const m = value.match(/^(\d{2})[/-](\d{2})[/-](\d{4})/);
  if (m) return new Date(`${m[3]}-${m[2]}-${m[1]}T12:00:00`);
  return new Date(NaN);
}

/** Compare statement lines against expenses, ledger entries, sales money, transfers and COD settlements of one bank account. */
export async function checkBankStatement(bankAccountId: string, csv: string): Promise<StatementCheckResult> {
  const bank = await prisma.bankAccount.findUnique({ where: { id: bankAccountId }, select: { id: true } });
  if (!bank) throw new ApiError(422, 'Select a valid bank account.', 'INVALID_BANK_ACCOUNT');
  const lines = parseStatementCsv(csv);
  if (lines.length === 0) throw new ApiError(422, 'No statement rows found. Use columns: date, description, amount, transaction id (optional).', 'EMPTY_STATEMENT');
  const [expenses, investments, sales, transfers, cod] = await Promise.all([
    prisma.expense.findMany({ where: { bankAccountId }, select: { id: true, amount: true, transactionId: true, spentOn: true } }),
    prisma.investment.findMany({ where: { bankAccountId }, select: { id: true, kind: true, amount: true, transactionId: true, investedOn: true } }),
    prisma.orderMoney.findMany({ where: { bankAccountId }, select: { id: true, kind: true, amount: true, transactionId: true, occurredOn: true } }),
    prisma.bankTransfer.findMany({ where: { OR: [{ fromBankAccountId: bankAccountId }, { toBankAccountId: bankAccountId }] }, select: { id: true, fromBankAccountId: true, toBankAccountId: true, amount: true, transactionId: true, transferredOn: true } }),
    prisma.codSettlement.findMany({ where: { bankAccountId }, select: { id: true, settledAmount: true, transactionId: true, settledOn: true } }),
  ]);
  const candidates: { key: string; in: boolean; amount: number; transactionId: string | null; date: Date; used: boolean }[] = [];
  for (const e of expenses) candidates.push({ key: `E:${e.id}`, in: false, amount: Number(e.amount), transactionId: e.transactionId, date: e.spentOn, used: false });
  for (const i of investments) candidates.push({ key: `I:${i.id}`, in: i.kind === 'INVESTMENT', amount: Number(i.amount), transactionId: i.transactionId, date: i.investedOn, used: false });
  for (const s of sales) candidates.push({ key: `S:${s.id}`, in: s.kind === 'INCOME', amount: Number(s.amount), transactionId: s.transactionId, date: s.occurredOn, used: false });
  for (const t of transfers) candidates.push({ key: `T:${t.id}`, in: t.toBankAccountId === bankAccountId, amount: Number(t.amount), transactionId: t.transactionId, date: t.transferredOn, used: false });
  for (const c of cod) if (Number(c.settledAmount) > 0) candidates.push({ key: `C:${c.id}`, in: true, amount: Number(c.settledAmount), transactionId: c.transactionId, date: c.settledOn ?? new Date(0), used: false });

  const unmatched: StatementCheckResult['unmatched'] = [];
  let matched = 0;
  for (const line of lines) {
    const lineDate = parseDateLoose(line.date);
    const inMoney = line.amount > 0;
    const absAmount = Math.abs(line.amount);
    const ordered = [...candidates].filter((c) => !c.used && c.in === inMoney && Math.abs(c.amount - absAmount) < 0.005).sort((a, b) => {
      if (line.transactionId) {
        const am = a.transactionId?.toLowerCase() === line.transactionId.toLowerCase() ? 0 : 1;
        const bm = b.transactionId?.toLowerCase() === line.transactionId.toLowerCase() ? 0 : 1;
        if (am !== bm) return am - bm;
      }
      return Math.abs(a.date.getTime() - lineDate.getTime()) - Math.abs(b.date.getTime() - lineDate.getTime());
    });
    const best = ordered[0];
    const days = best ? Math.abs(best.date.getTime() - lineDate.getTime()) / 86400000 : Infinity;
    const txnOk = !line.transactionId || !best?.transactionId || best.transactionId.toLowerCase() === line.transactionId.toLowerCase();
    if (best && days <= 10 && txnOk) {
      best.used = true;
      matched += 1;
    } else {
      unmatched.push(line);
    }
  }
  return { lines: lines.length, matched, unmatched };
}
