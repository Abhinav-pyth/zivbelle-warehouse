import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { deleteCodSettlement, settleCodSettlement } from '@/lib/accounts-extra';
import { auditSafe } from '@/lib/audit';

const schema = z.object({
  amount: z.number().finite().positive().max(100_000_000),
  bankAccountId: z.string().trim().optional().nullable(),
  transactionId: z.string().trim().max(120).optional().nullable(),
  settledOn: z.string().trim().optional().nullable(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const body = schema.parse(await readJson(request));
    const item = await settleCodSettlement(id, body, user);
    await auditSafe({ userId: user.id, action: 'COD_SETTLED', entityType: 'COD_SETTLEMENT', entityId: id, details: { amount: body.amount } });
    return NextResponse.json({ id: item.id });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    await deleteCodSettlement(id);
    await auditSafe({ userId: user.id, action: 'COD_SETTLEMENT_DELETED', entityType: 'COD_SETTLEMENT', entityId: id });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
