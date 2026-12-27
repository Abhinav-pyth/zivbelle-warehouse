import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { jsonError, readJson, parseSearchParams } from '@/lib/http';
import { requireApiUser } from '@/lib/auth';
import { createBankTransfer } from '@/lib/accounts';
import { assertUniqueTxn } from '@/lib/accounts-extra';
import { auditSafe } from '@/lib/audit';

const createSchema = z.object({
  fromBankAccountId: z.string().trim().min(1),
  toBankAccountId: z.string().trim().min(1),
  amount: z.number().finite().positive().max(100_000_000),
  transferredOn: z.string().trim().optional().nullable(),
  transactionId: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'reports.financial' });
    const { searchParams } = parseSearchParams(request.url);
    const accountId = searchParams.get('accountId')?.trim() || undefined;
    const page = Math.max(1, Number(searchParams.get('page')) || 1);
    const requestedSize = Number(searchParams.get('pageSize')) || 25;
    const pageSize = [25, 50, 100].includes(requestedSize) ? requestedSize : Math.min(100, Math.max(1, requestedSize));
    const where = accountId ? { OR: [{ fromBankAccountId: accountId }, { toBankAccountId: accountId }] } : undefined;
    const [count, items] = await Promise.all([
      prisma.bankTransfer.count({ where }),
      prisma.bankTransfer.findMany({
        where,
        orderBy: { transferredOn: 'desc' },
        include: {
          fromBankAccount: { select: { id: true, bankName: true } },
          toBankAccount: { select: { id: true, bankName: true } },
          createdBy: { select: { name: true } },
        },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    const totalPages = pageSize > 0 ? Math.ceil(count / pageSize) : 0;
    return NextResponse.json({
      items: items.map((t) => ({
        id: t.id,
        fromBankAccountId: t.fromBankAccountId,
        fromBankAccountName: t.fromBankAccount.bankName,
        toBankAccountId: t.toBankAccountId,
        toBankAccountName: t.toBankAccount.bankName,
        amount: Number(t.amount),
        transferredOn: t.transferredOn.toISOString(),
        transactionId: t.transactionId,
        notes: t.notes,
        createdByName: t.createdBy?.name ?? null,
      })),
      total: count,
      page,
      pageSize,
      totalPages,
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
    const item = await createBankTransfer(body, user);
    await auditSafe({
      userId: user.id, action: 'BANK_TRANSFER_CREATED', entityType: 'BANK_TRANSFER', entityId: item.id,
      details: { from: body.fromBankAccountId, to: body.toBankAccountId, amount: body.amount },
    });
    return NextResponse.json({ id: item.id }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
