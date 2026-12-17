import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { deleteOrderMoney } from '@/lib/accounts';
import { auditSafe } from '@/lib/audit';

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const existing = await prisma.orderMoney.findUnique({ where: { id } });
    await deleteOrderMoney(id);
    await auditSafe({ userId: user.id, action: 'ORDER_MONEY_DELETED', entityType: 'ORDER_MONEY', entityId: id, details: { snapshot: existing } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
