import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { approvePurchaseOrder } from '@/lib/purchase-orders';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'purchase-orders.approve' });
    const { id } = await params;
    const po = await approvePurchaseOrder(id, user);
    await auditSafe({ userId: user.id, action: 'PURCHASE_ORDER_APPROVED', entityType: 'PURCHASE_ORDER', entityId: po.id, details: { poNumber: po.poNumber } });
    return NextResponse.json(serialize({ purchaseOrder: po, message: `Purchase order ${po.poNumber} approved.` }));
  } catch (error) {
    return jsonError(error);
  }
}
