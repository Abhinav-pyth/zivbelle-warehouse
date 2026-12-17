import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { reserveOrder } from '@/lib/orders';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'orders.pick' });
    const { id } = await params;
    const order = await reserveOrder(id, user);
    await auditSafe({ userId: user.id, action: 'ORDER_RESERVED', entityType: 'ORDER', entityId: id, details: { orderNumber: order.orderNumber } });
    return NextResponse.json(serialize({ order, message: `Stock reserved for ${order.orderNumber}. Available stock decreased.` }));
  } catch (error) {
    return jsonError(error);
  }
}
