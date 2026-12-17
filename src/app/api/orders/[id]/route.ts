import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError } from '@/lib/http';
import { getOrderById } from '@/lib/orders';
import { serialize } from '@/lib/utils';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiUser(request, { permission: 'orders.read' });
    const { id } = await params;
    const order = await getOrderById(id);
    if (!order) throw new ApiError(404, 'Order not found.', 'ORDER_NOT_FOUND');
    return NextResponse.json(serialize({ order }));
  } catch (error) {
    return jsonError(error);
  }
}
