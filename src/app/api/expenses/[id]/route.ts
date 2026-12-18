import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { requireApiUser } from '@/lib/auth';
import { EXPENSE_CATEGORIES } from '@/lib/account-math';
import { deleteReceiptFile } from '@/lib/accounts';
import { assertUniqueTxn } from '@/lib/accounts-extra';
import { auditSafe } from '@/lib/audit';

const RECEIPT_URL = /^\/api\/(expenses\/receipt\/[a-zA-Z0-9-]+\.(webp|pdf)|files\/[a-zA-Z0-9]+)$/;

const updateSchema = z.object({
  category: z.enum(EXPENSE_CATEGORIES).optional(),
  description: z.string().trim().min(2).max(200).optional(),
  amount: z.number().finite().positive().max(100_000_000).optional(),
  transactionId: z.string().trim().max(120).optional().nullable(),
  bankAccountId: z.string().trim().optional().nullable(),
  purchaseId: z.string().trim().optional().nullable(),
  manufacturerId: z.string().trim().optional().nullable(),
  receiptUrl: z.string().trim().regex(RECEIPT_URL, 'Receipt file is not valid.').optional().nullable(),
  receiptName: z.string().trim().max(200).optional().nullable(),
  spentOn: z.string().trim().optional(),
  paidBy: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const body = updateSchema.parse(await readJson(request));
    await assertUniqueTxn(body.transactionId, { expenseId: id });
    const data: Record<string, unknown> = {};
    if (body.category !== undefined) data.category = body.category;
    if (body.description !== undefined) data.description = body.description;
    if (body.amount !== undefined) data.amount = body.amount;
    if (body.transactionId !== undefined) data.transactionId = body.transactionId;
    if (body.bankAccountId !== undefined) {
      if (body.bankAccountId) {
        const bank = await prisma.bankAccount.findUnique({ where: { id: body.bankAccountId }, select: { id: true } });
        if (!bank) throw new ApiError(422, 'Select a valid bank account.', 'INVALID_BANK_ACCOUNT');
      }
      data.bankAccountId = body.bankAccountId || null;
    }
    if (body.purchaseId !== undefined) {
      if (body.purchaseId) {
        const purchase = await prisma.purchase.findUnique({ where: { id: body.purchaseId }, select: { id: true, expense: { select: { id: true } } } });
        if (!purchase) throw new ApiError(422, 'Select a valid stock purchase.', 'INVALID_PURCHASE');
        if (purchase.expense && purchase.expense.id !== id) throw new ApiError(409, 'This purchase is already linked to another expense.', 'PURCHASE_LINKED');
      }
      data.purchaseId = body.purchaseId || null;
    }
    if (body.manufacturerId !== undefined) {
      if (body.manufacturerId) {
        const mfg = await prisma.manufacturer.findUnique({ where: { id: body.manufacturerId }, select: { id: true, deletedAt: true } });
        if (!mfg || mfg.deletedAt) throw new ApiError(422, 'Select a valid manufacturer.', 'INVALID_MANUFACTURER');
      }
      data.manufacturerId = body.manufacturerId || null;
    }
    if (body.receiptUrl !== undefined) {
      data.receiptUrl = body.receiptUrl || null;
      data.receiptName = body.receiptUrl ? (body.receiptName || null) : null;
    }
    if (body.spentOn !== undefined) {
      const date = new Date(body.spentOn);
      if (Number.isNaN(date.getTime())) throw new ApiError(422, 'Date is invalid.', 'INVALID_DATE');
      data.spentOn = date;
    }
    if (body.paidBy !== undefined) data.paidBy = body.paidBy;
    if (body.notes !== undefined) data.notes = body.notes;
    const item = await prisma.expense.update({ where: { id }, data });
    await auditSafe({ userId: user.id, action: 'EXPENSE_UPDATED', entityType: 'EXPENSE', entityId: id, details: { changes: Object.keys(data) } });
    return NextResponse.json({ id: item.id });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const existing = await prisma.expense.findUnique({ where: { id } });
    await prisma.expense.delete({ where: { id } });
    await deleteReceiptFile(existing?.receiptUrl);
    await auditSafe({ userId: user.id, action: 'EXPENSE_DELETED', entityType: 'EXPENSE', entityId: id, details: { snapshot: existing } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
