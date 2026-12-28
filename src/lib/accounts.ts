import { unlink } from 'fs/promises';
import path from 'path';
import { prisma } from './db';
import { ApiError } from './http';
import type { SessionUser } from './auth';
import { SALES_MONEY_KINDS, type SalesMoneyKind } from './account-math';
import { assertUniqueTxn } from './accounts-extra';
import { deleteFileAsset } from './file-assets';

export interface BankTransferInput {
  fromBankAccountId: string;
  toBankAccountId: string;
  amount: number;
  transferredOn?: string | null;
  transactionId?: string | null;
  notes?: string | null;
}

/** Move money between two bank accounts. Both accounts must exist and differ. */
export async function createBankTransfer(input: BankTransferInput, user: SessionUser) {
  if (!input.fromBankAccountId || !input.toBankAccountId) {
    throw new ApiError(422, 'Select the from and to bank accounts.', 'INVALID_ACCOUNT');
  }
  if (input.fromBankAccountId === input.toBankAccountId) {
    throw new ApiError(422, 'Choose two different bank accounts.', 'SAME_ACCOUNT');
  }
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) {
    throw new ApiError(422, 'Transfer amount must be more than zero.', 'INVALID_AMOUNT');
  }
  const transferredOn = input.transferredOn ? new Date(input.transferredOn) : new Date();
  if (Number.isNaN(transferredOn.getTime())) {
    throw new ApiError(422, 'Transfer date is invalid.', 'INVALID_DATE');
  }
  const accounts = await prisma.bankAccount.findMany({ where: { id: { in: [input.fromBankAccountId, input.toBankAccountId] } }, select: { id: true } });
  if (accounts.length !== 2) {
    throw new ApiError(422, 'Select valid bank accounts.', 'INVALID_ACCOUNT');
  }
  return prisma.bankTransfer.create({
    data: {
      fromBankAccountId: input.fromBankAccountId,
      toBankAccountId: input.toBankAccountId,
      amount,
      transferredOn,
      transactionId: input.transactionId?.trim() || null,
      notes: input.notes?.trim() || null,
      createdById: user.id,
    },
  });
}

export interface OrderMoneyInput {
  kind: string;
  amount: number;
  bankAccountId?: string | null;
  transactionId?: string | null;
  occurredOn?: string | null;
  notes?: string | null;
}

/** Record sales money for one order: order income, a courier fee or a refund. */
export async function createOrderMoney(orderId: string, input: OrderMoneyInput, user: SessionUser) {
  const kind = input.kind as SalesMoneyKind;
  if (!(SALES_MONEY_KINDS as readonly string[]).includes(kind)) {
    throw new ApiError(422, 'Money type must be order income, courier fee or refund.', 'INVALID_MONEY_KIND');
  }
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) {
    throw new ApiError(422, 'Amount must be more than zero.', 'INVALID_AMOUNT');
  }
  const occurredOn = input.occurredOn ? new Date(input.occurredOn) : new Date();
  if (Number.isNaN(occurredOn.getTime())) {
    throw new ApiError(422, 'Date is invalid.', 'INVALID_DATE');
  }
  await assertUniqueTxn(input.transactionId);
  return prisma.$transaction(async (tx) => {
    // Lock the order so two clicks cannot record the income twice.
    const order = await tx.order.findUnique({ where: { id: orderId }, select: { id: true, orderNumber: true } });
    if (!order) throw new ApiError(404, 'Order not found.', 'ORDER_NOT_FOUND');
    if (input.bankAccountId) {
      const bank = await tx.bankAccount.findUnique({ where: { id: input.bankAccountId }, select: { id: true } });
      if (!bank) throw new ApiError(422, 'Select a valid bank account.', 'INVALID_BANK_ACCOUNT');
    }
    if (kind === 'INCOME') {
      const existing = await tx.orderMoney.findFirst({ where: { orderId, kind: 'INCOME' }, select: { id: true } });
      if (existing) {
        throw new ApiError(409, `Order income is already recorded for order ${order.orderNumber}. Delete it first to record it again.`, 'INCOME_EXISTS');
      }
    }
    return tx.orderMoney.create({
      data: {
        orderId,
        kind,
        amount,
        bankAccountId: input.bankAccountId || null,
        transactionId: input.transactionId?.trim() || null,
        occurredOn,
        notes: input.notes?.trim() || null,
        createdById: user.id,
      },
    });
  });
}

/** Remove one sales money entry. */
export async function deleteOrderMoney(id: string) {
  const existing = await prisma.orderMoney.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw new ApiError(404, 'Money entry not found.', 'NOT_FOUND');
  await prisma.orderMoney.delete({ where: { id } });
}

/** Folder for expense bill files. It is outside public, so files are only served to signed-in users. */
export function receiptDir() {
  const isServerless = process.env.VERCEL === '1' || (typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers');
  if (isServerless) {
    const root = (process.env.VERCEL && process.env.TMPDIR?.trim()) || '/tmp';
    return path.join(root, 'zivbelle-receipts');
  }
  return path.join(process.cwd(), 'storage', 'receipts');
}

export const RECEIPT_NAME = /^[a-zA-Z0-9-]+\.(webp|pdf)$/;

/** Remove an uploaded receipt (database asset or legacy file). Ignores missing files. */
export async function deleteReceiptFile(url: string | null | undefined) {
  if (!url) return;
  if (url.startsWith('/api/files/')) {
    const id = url.split('/').pop();
    if (!id) return;
    await deleteFileAsset(id);
    return;
  }
  if (!url.startsWith('/api/expenses/receipt/')) return;
  const name = path.basename(url);
  if (!RECEIPT_NAME.test(name)) return;
  try {
    await unlink(path.join(receiptDir(), name));
  } catch {
    // The file may already be gone. The database row is the source of truth.
  }
}
