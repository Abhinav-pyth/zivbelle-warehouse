import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { cancelOrder } from '@/lib/orders';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

const schema = z.object({ reason: z.string().trim().max(300).optional() });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'orders.cancel' });
    const { id } = await params;
    let reason: string | undefined;
    try {
      reason = schema.parse(await readJson(request)).reason;
    } catch {
      reason = undefined;
    }
    const order = await cancelOrder(id, user, reason);
    await auditSafe({ userId: user.id, action: 'ORDER_CANCELLED', entityType: 'ORDER', entityId: id, details: { orderNumber: order.orderNumber, reason } });
    return NextResponse.json(serialize({ order, message: `Order ${order.orderNumber} cancelled.${order.items.length ? ' Any reserved stock was released.' : ''}` }));
  } catch (error) {
    return jsonError(error);
  }
}
