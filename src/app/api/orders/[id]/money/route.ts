import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { createOrderMoney } from '@/lib/accounts';
import { SALES_MONEY_KINDS } from '@/lib/account-math';
import { auditSafe } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const createSchema = z.object({
  kind: z.enum(SALES_MONEY_KINDS),
  amount: z.number().finite().positive().max(100_000_000),
  bankAccountId: z.string().trim().optional().nullable(),
  transactionId: z.string().trim().max(120).optional().nullable(),
  occurredOn: z.string().trim().optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const items = await prisma.orderMoney.findMany({
      where: { orderId: id },
      orderBy: { occurredOn: 'desc' },
      include: { bankAccount: { select: { id: true, bankName: true } } },
    });
    return NextResponse.json({
      items: items.map((m) => ({
        id: m.id,
        kind: m.kind,
        amount: Number(m.amount),
        bankAccountId: m.bankAccountId,
        bankAccountName: m.bankAccount?.bankName ?? null,
        transactionId: m.transactionId,
        occurredOn: m.occurredOn.toISOString(),
        notes: m.notes,
      })),
    });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const body = createSchema.parse(await readJson(request));
    const item = await createOrderMoney(id, body, user);
    await auditSafe({
      userId: user.id,
      action: 'ORDER_MONEY_RECORDED',
      entityType: 'ORDER',
      entityId: id,
      details: { kind: item.kind, amount: Number(item.amount), bankAccountId: item.bankAccountId },
    });
    return NextResponse.json({ id: item.id }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
