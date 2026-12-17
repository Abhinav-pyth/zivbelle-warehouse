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
    const items = await prisma.bankTransfer.findMany({
      where: accountId ? { OR: [{ fromBankAccountId: accountId }, { toBankAccountId: accountId }] } : undefined,
      orderBy: { transferredOn: 'desc' },
      include: {
        fromBankAccount: { select: { id: true, bankName: true } },
        toBankAccount: { select: { id: true, bankName: true } },
        createdBy: { select: { name: true } },
      },
    });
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
