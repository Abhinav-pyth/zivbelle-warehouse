import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { dispatchOrder } from '@/lib/orders';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

const schema = z.object({
  courier: z.string().trim().min(2).max(80),
  awbNumber: z.string().trim().min(4).max(80),
  trackingStatus: z.string().trim().max(60).optional(),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'orders.dispatch' });
    const { id } = await params;
    const body = schema.parse(await readJson(request));
    const order = await dispatchOrder(id, body, user);
    await auditSafe({
      userId: user.id, action: 'ORDER_DISPATCHED', entityType: 'ORDER', entityId: id,
      details: { orderNumber: order.orderNumber, courier: body.courier, awbNumber: body.awbNumber },
    });
    return NextResponse.json(serialize({ order, message: `Order ${order.orderNumber} dispatched. Stock sold and reserved quantities were updated.` }));
  } catch (error) {
    return jsonError(error);
  }
}
