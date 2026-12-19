import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson, parseSearchParams } from '@/lib/http';
import { createFollowUp, DUE_DATE_PATTERN, getDueFollowUps } from '@/lib/customers';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const createSchema = z.object({
  customerId: z.string().trim().min(1),
  title: z.string().trim().min(2).max(200),
  notes: z.string().trim().max(2000).nullable().optional(),
  dueDate: z.string().trim().regex(DUE_DATE_PATTERN, 'Due date must use the YYYY-MM-DD format.'),
});

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'customers.read' });
    const q = parseSearchParams(request.url);
    if (q.get('scope') === 'dueToday') {
      const due = await getDueFollowUps();
      return NextResponse.json(serialize(due));
    }
    const customerId = q.get('customerId').trim();
    if (!customerId) {
      const due = await getDueFollowUps();
      return NextResponse.json(serialize({ items: due.items, total: due.count }));
    }
    const items = await prisma.customerFollowUp.findMany({
      where: { customerId },
      orderBy: [{ status: 'asc' }, { dueDate: 'asc' }],
      include: { createdBy: { select: { name: true } } },
    });
    return NextResponse.json(serialize({ items }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'customers.write' });
    const body = createSchema.parse(await readJson(request));
    const followUp = await createFollowUp({ ...body, createdById: user.id });
    await auditSafe({
      userId: user.id, action: 'FOLLOWUP_CREATED', entityType: 'CUSTOMER_FOLLOWUP', entityId: followUp.id,
      details: { customerId: followUp.customerId, title: followUp.title, dueDate: body.dueDate },
    });
    return NextResponse.json(serialize({ followUp }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
