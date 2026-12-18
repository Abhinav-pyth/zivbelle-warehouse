import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { auditSafe } from '@/lib/audit';
import { jsonError, readJson } from '@/lib/http';
import { deleteRecurringExpense } from '@/lib/accounts-extra';

const schema = z.object({ isActive: z.boolean() });

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const body = schema.parse(await readJson(request));
    const item = await prisma.recurringExpense.update({ where: { id }, data: { isActive: body.isActive } });
    await auditSafe({ userId: user.id, action: 'RECURRING_EXPENSE_UPDATED', entityType: 'RECURRING_EXPENSE', entityId: id, details: { isActive: body.isActive } });
    return NextResponse.json({ id: item.id });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    await deleteRecurringExpense(id);
    await auditSafe({ userId: user.id, action: 'RECURRING_EXPENSE_DELETED', entityType: 'RECURRING_EXPENSE', entityId: id });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
