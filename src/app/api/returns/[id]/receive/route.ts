import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { receiveReturnScan } from '@/lib/commerce';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

const schema = z.object({ sku: z.string().trim().min(1).max(100), quantity: z.number().int().min(1).max(10_000).optional(), idempotencyKey: z.string().trim().max(150).optional() });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'returns.receive' });
    const { id } = await params;
    const body = schema.parse(await readJson(request));
    const ret = await receiveReturnScan(id, body.sku, user, body.quantity ?? 1, body.idempotencyKey);
    await auditSafe({ userId: user.id, action: 'RETURN_RECEIVED_SCAN', entityType: 'RETURN', entityId: id, details: { sku: body.sku, quantity: body.quantity ?? 1, status: ret.status } });
    return NextResponse.json(serialize({
      return: ret,
      message: ret.status === 'RECEIVED'
        ? `All returned items received. Return ${ret.returnNumber} is ready for inspection.`
        : `Returned item received (${body.sku}). Stock is not restored yet.`,
    }));
  } catch (error) {
    return jsonError(error);
  }
}
