import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { deleteFollowUp, DUE_DATE_PATTERN, updateFollowUp } from '@/lib/customers';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

const updateSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  dueDate: z.string().trim().regex(DUE_DATE_PATTERN, 'Due date must use the YYYY-MM-DD format.').optional(),
  status: z.enum(['OPEN', 'DONE']).optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'customers.write' });
    const { id } = await params;
    const body = updateSchema.parse(await readJson(request));
    const followUp = await updateFollowUp(id, body);
    await auditSafe({
      userId: user.id, action: body.status === 'DONE' ? 'FOLLOWUP_COMPLETED' : 'FOLLOWUP_UPDATED',
      entityType: 'CUSTOMER_FOLLOWUP', entityId: id, details: { customerId: followUp.customerId, title: followUp.title, status: followUp.status },
    });
    return NextResponse.json(serialize({ followUp }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'customers.write' });
    const { id } = await params;
    const removed = await deleteFollowUp(id);
    await auditSafe({
      userId: user.id, action: 'FOLLOWUP_DELETED', entityType: 'CUSTOMER_FOLLOWUP', entityId: id,
      details: { customerId: removed.customerId, title: removed.title },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
