import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { inspectReturn } from '@/lib/commerce';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

const schema = z.object({
  inspectionNotes: z.string().trim().max(1000).nullable().optional(),
  items: z.array(z.object({
    itemId: z.string().min(1),
    condition: z.enum(['RESALABLE', 'DAMAGED', 'REJECTED']),
    inspectedQty: z.number().int().min(0).max(10_000).optional(),
  })).min(1),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'returns.inspect' });
    const { id } = await params;
    const body = schema.parse(await readJson(request));
    const ret = await inspectReturn(id, body, user);
    await auditSafe({ userId: user.id, action: 'RETURN_INSPECTED', entityType: 'RETURN', entityId: id, details: { conditions: body.items, inspectionNotes: body.inspectionNotes } });
    return NextResponse.json(serialize({ return: ret, message: `Inspection saved for ${ret.returnNumber}. Stock is still unchanged until approval.` }));
  } catch (error) {
    return jsonError(error);
  }
}
