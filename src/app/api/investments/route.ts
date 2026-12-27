import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { ApiError, jsonError, readJson, parseSearchParams } from '@/lib/http';
import { requireApiUser } from '@/lib/auth';
import { auditSafe } from '@/lib/audit';
import { LEDGER_KINDS } from '@/lib/account-math';
import { assertUniqueTxn } from '@/lib/accounts-extra';

const createSchema = z.object({
  partnerId: z.string().trim().optional().nullable(),
  partnerName: z.string().trim().min(2).max(120).optional(),
  kind: z.enum(LEDGER_KINDS).default('INVESTMENT'),
  amount: z.number().finite().positive().max(100_000_000),
  transactionId: z.string().trim().max(120).optional().nullable(),
  bankAccountId: z.string().trim().optional().nullable(),
  investedOn: z.string().trim().optional(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'reports.financial' });
    const { searchParams } = parseSearchParams(request.url);
    const partner = searchParams.get('partner')?.trim() || undefined;
    const partnerId = searchParams.get('partnerId')?.trim() || undefined;
    const kind = searchParams.get('kind')?.trim() || undefined;
    const bankAccountId = searchParams.get('bankAccountId')?.trim() || undefined;
    const transactionId = searchParams.get('transactionId')?.trim() || undefined;
    const from = searchParams.get('from')?.trim();
    const to = searchParams.get('to')?.trim();
    const q = searchParams.get('q')?.trim();
    const page = Math.max(1, Number(searchParams.get('page')) || 1);
    const requestedSize = Number(searchParams.get('pageSize')) || 25;
    const pageSize = [25, 50, 100].includes(requestedSize) ? requestedSize : Math.min(100, Math.max(1, requestedSize));

    const where: Record<string, unknown> = {};
    if (partner) where.partnerName = { equals: partner, mode: 'insensitive' };
    if (partnerId) where.partnerId = partnerId;
    if (kind && (LEDGER_KINDS as readonly string[]).includes(kind)) where.kind = kind;
    if (bankAccountId) where.bankAccountId = bankAccountId;
    if (transactionId) where.transactionId = { contains: transactionId, mode: 'insensitive' };
    if (from || to) {
      where.investedOn = {};
      if (from) (where.investedOn as Record<string, unknown>).gte = new Date(from);
      if (to) (where.investedOn as Record<string, unknown>).lte = new Date(to);
    }
    if (q) where.OR = [
      { notes: { contains: q, mode: 'insensitive' } },
      { partnerName: { contains: q, mode: 'insensitive' } },
      { transactionId: { contains: q, mode: 'insensitive' } },
    ];

    const [count, items] = await Promise.all([
      prisma.investment.count({ where }),
      prisma.investment.findMany({
        where,
        orderBy: { investedOn: 'desc' },
        include: {
          createdBy: { select: { name: true } },
          partner: { select: { id: true, name: true, phone: true, email: true } },
          bankAccount: { select: { id: true, bankName: true } },
        },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    const agg = await prisma.investment.aggregate({ where, _sum: { amount: true } });
    const totalAmount = Number(agg._sum.amount ?? 0);
    const partners = await prisma.partner.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } });
    const distinct = await prisma.investment.findMany({ select: { partnerName: true }, distinct: ['partnerName'] });
    const totalPages = pageSize > 0 ? Math.ceil(count / pageSize) : 0;
    return NextResponse.json({
      items: items.map((i) => ({
        id: i.id,
        partnerId: i.partnerId,
        partner: i.partner,
        partnerName: i.partnerName,
        kind: i.kind,
        amount: Number(i.amount),
        transactionId: i.transactionId,
        bankAccountId: i.bankAccountId,
        bankAccountName: i.bankAccount?.bankName ?? null,
        investedOn: i.investedOn.toISOString(),
        notes: i.notes,
        createdByName: i.createdBy?.name ?? null,
        createdAt: i.createdAt.toISOString(),
      })),
      total: count,
      totalAmount,
      page,
      pageSize,
      totalPages,
      partners,
      distinctPartners: distinct.map((p) => p.partnerName).sort(),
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
    let partnerName = body.partnerName;
    if (body.partnerId) {
      const p = await prisma.partner.findUnique({ where: { id: body.partnerId } });
      if (!p) throw new ApiError(404, 'Partner not found.', 'NOT_FOUND');
      partnerName = p.name;
    }
    if (!partnerName) throw new ApiError(422, 'Partner is required.', 'VALIDATION_ERROR');
    if (body.bankAccountId) {
      const bank = await prisma.bankAccount.findUnique({ where: { id: body.bankAccountId }, select: { id: true } });
      if (!bank) throw new ApiError(422, 'Select a valid bank account.', 'INVALID_BANK_ACCOUNT');
    }
    const investedOn = body.investedOn ? new Date(body.investedOn) : new Date();
    if (Number.isNaN(investedOn.getTime())) throw new ApiError(422, 'Date is invalid.', 'INVALID_DATE');
    const item = await prisma.investment.create({
      data: {
        partnerId: body.partnerId ?? null,
        partnerName,
        kind: body.kind,
        amount: body.amount,
        transactionId: body.transactionId || null,
        bankAccountId: body.bankAccountId || null,
        investedOn,
        notes: body.notes || null,
        createdById: user.id,
      },
    });
    await auditSafe({ userId: user.id, action: 'INVESTMENT_CREATED', entityType: 'INVESTMENT', entityId: item.id, details: { partnerName, kind: body.kind, amount: body.amount } });
    return NextResponse.json({ id: item.id }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
