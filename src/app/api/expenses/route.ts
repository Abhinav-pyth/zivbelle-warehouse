import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { ApiError, jsonError, readJson, parseSearchParams } from '@/lib/http';
import { requireApiUser } from '@/lib/auth';
import { EXPENSE_CATEGORIES } from '@/lib/account-math';
import { assertUniqueTxn } from '@/lib/accounts-extra';
import { auditSafe } from '@/lib/audit';

const RECEIPT_URL = /^\/api\/(expenses\/receipt\/[a-zA-Z0-9-]+\.(webp|pdf)|files\/[a-zA-Z0-9]+)$/;

const createSchema = z.object({
  category: z.enum(EXPENSE_CATEGORIES),
  description: z.string().trim().min(2).max(200),
  amount: z.number().finite().positive().max(100_000_000),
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

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'reports.financial' });
    const { searchParams } = parseSearchParams(request.url);
    const category = searchParams.get('category')?.trim() || undefined;
    const paidBy = searchParams.get('paidBy')?.trim() || undefined;
    const bankAccountId = searchParams.get('bankAccountId')?.trim() || undefined;
    const manufacturerId = searchParams.get('manufacturerId')?.trim() || undefined;
    const transactionId = searchParams.get('transactionId')?.trim() || undefined;
    const from = searchParams.get('from')?.trim();
    const to = searchParams.get('to')?.trim();
    const q = searchParams.get('q')?.trim();
    const page = Math.max(1, Number(searchParams.get('page')) || 1);
    const requestedSize = Number(searchParams.get('pageSize')) || 25;
    const pageSize = [25, 50, 100].includes(requestedSize) ? requestedSize : Math.min(100, Math.max(1, requestedSize));

    const where: Record<string, unknown> = {};
    if (category) where.category = category;
    if (paidBy) where.paidBy = { equals: paidBy, mode: 'insensitive' };
    if (bankAccountId) where.bankAccountId = bankAccountId;
    if (manufacturerId) where.manufacturerId = manufacturerId;
    if (transactionId) where.transactionId = { contains: transactionId, mode: 'insensitive' };
    if (from || to) {
      where.spentOn = {};
      if (from) (where.spentOn as Record<string, unknown>).gte = new Date(from);
      if (to) (where.spentOn as Record<string, unknown>).lte = new Date(to);
    }
    if (q) where.OR = [
      { description: { contains: q, mode: 'insensitive' } },
      { notes: { contains: q, mode: 'insensitive' } },
      { paidBy: { contains: q, mode: 'insensitive' } },
      { transactionId: { contains: q, mode: 'insensitive' } },
    ];

    const [count, items] = await Promise.all([
      prisma.expense.count({ where }),
      prisma.expense.findMany({
        where,
        orderBy: { spentOn: 'desc' },
        include: {
          bankAccount: { select: { id: true, bankName: true } },
          purchase: { select: { id: true, purchaseNumber: true, supplier: { select: { name: true } } } },
          manufacturer: { select: { id: true, name: true } },
        },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    const agg = await prisma.expense.aggregate({ where, _sum: { amount: true } });
    const totalAmount = Number(agg._sum.amount ?? 0);
    const byCategory = EXPENSE_CATEGORIES.map((c) => ({
      category: c,
      total: items.filter((e) => e.category === c).reduce((s, e) => s + Number(e.amount), 0),
    }));
    const paidBys = await prisma.expense.findMany({ select: { paidBy: true }, distinct: ['paidBy'] });
    const totalPages = pageSize > 0 ? Math.ceil(count / pageSize) : 0;
    return NextResponse.json({
      items: items.map((e) => ({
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
        spentOn: e.spentOn.toISOString(),
        paidBy: e.paidBy,
        notes: e.notes,
        createdAt: e.createdAt.toISOString(),
      })),
      total: count,
      totalAmount,
      page,
      pageSize,
      totalPages,
      byCategory,
      paidBys: paidBys.map((p) => p.paidBy).filter(Boolean).sort(),
    });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const body = createSchema.parse(await readJson(request));
    await assertUniqueTxn(body.transactionId);
    if (body.bankAccountId) {
      const bank = await prisma.bankAccount.findUnique({ where: { id: body.bankAccountId }, select: { id: true } });
      if (!bank) throw new ApiError(422, 'Select a valid bank account.', 'INVALID_BANK_ACCOUNT');
    }
    if (body.purchaseId) {
      const purchase = await prisma.purchase.findUnique({ where: { id: body.purchaseId }, select: { id: true, expense: { select: { id: true } } } });
      if (!purchase) throw new ApiError(422, 'Select a valid stock purchase.', 'INVALID_PURCHASE');
      if (purchase.expense) throw new ApiError(409, 'This purchase is already linked to another expense.', 'PURCHASE_LINKED');
    }
    if (body.manufacturerId) {
      const mfg = await prisma.manufacturer.findUnique({ where: { id: body.manufacturerId }, select: { id: true, deletedAt: true } });
      if (!mfg || mfg.deletedAt) throw new ApiError(422, 'Select a valid manufacturer.', 'INVALID_MANUFACTURER');
    }
    const spentOn = body.spentOn ? new Date(body.spentOn) : new Date();
    if (Number.isNaN(spentOn.getTime())) throw new ApiError(422, 'Date is invalid.', 'INVALID_DATE');
    const item = await prisma.expense.create({
      data: {
        category: body.category,
        description: body.description,
        amount: body.amount,
        transactionId: body.transactionId || null,
        bankAccountId: body.bankAccountId || null,
        purchaseId: body.purchaseId || null,
        manufacturerId: body.manufacturerId || null,
        receiptUrl: body.receiptUrl || null,
        receiptName: body.receiptUrl ? (body.receiptName || null) : null,
        spentOn,
        paidBy: body.paidBy || null,
        notes: body.notes || null,
        createdById: user.id,
      },
    });
    await auditSafe({ userId: user.id, action: 'EXPENSE_CREATED', entityType: 'EXPENSE', entityId: item.id, details: { category: item.category, amount: Number(item.amount), manufacturerId: item.manufacturerId } });
    return NextResponse.json({ id: item.id }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
