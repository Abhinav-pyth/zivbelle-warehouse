import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { cancelPurchaseOrder } from '@/lib/purchase-orders';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reorder.manage' });
    const { id } = await params;
    const po = await cancelPurchaseOrder(id);
    await auditSafe({ userId: user.id, action: 'PURCHASE_ORDER_CANCELLED', entityType: 'PURCHASE_ORDER', entityId: po.id, details: { poNumber: po.poNumber } });
    return NextResponse.json(serialize({ purchaseOrder: po, message: `Purchase order ${po.poNumber} cancelled.` }));
  } catch (error) {
    return jsonError(error);
  }
}
