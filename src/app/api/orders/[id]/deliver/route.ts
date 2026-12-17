import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { markOrderDelivered } from '@/lib/orders';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'orders.dispatch' });
    const { id } = await params;
    const order = await markOrderDelivered(id, user);
    await auditSafe({ userId: user.id, action: 'ORDER_DELIVERED', entityType: 'ORDER', entityId: id, details: { orderNumber: order.orderNumber } });
    return NextResponse.json(serialize({ order, message: `Order ${order.orderNumber} marked delivered.` }));
  } catch (error) {
    return jsonError(error);
  }
}
