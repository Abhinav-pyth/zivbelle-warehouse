import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { deleteDraftPurchaseOrder, updateDraftPurchaseOrder } from '@/lib/purchase-orders';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

const updateSchema = z.object({
  supplierId: z.string().min(1).optional(),
  expectedDeliveryDate: z.string().min(1).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  items: z
    .array(
      z.object({
        id: z.string().min(1),
        quantity: z.number(),
        unitCost: z.number(),
      }),
    )
    .min(1)
    .max(500)
    .optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reorder.manage' });
    const { id } = await params;
    const body = updateSchema.parse(await readJson(request));
    const po = await updateDraftPurchaseOrder(id, body, user);
    await auditSafe({
      userId: user.id,
      action: 'PURCHASE_ORDER_UPDATED',
      entityType: 'PURCHASE_ORDER',
      entityId: po.id,
      details: { poNumber: po.poNumber, items: po.items.length, totalAmount: Number(po.totalAmount) },
    });
    return NextResponse.json(serialize({ purchaseOrder: po, message: `Purchase order ${po.poNumber} updated.` }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reorder.manage' });
    const { id } = await params;
    const po = await deleteDraftPurchaseOrder(id);
    await auditSafe({
      userId: user.id,
      action: 'PURCHASE_ORDER_DELETED',
      entityType: 'PURCHASE_ORDER',
      entityId: po.id,
      details: { poNumber: po.poNumber },
    });
    return NextResponse.json({ message: `Purchase order ${po.poNumber} deleted.` });
  } catch (error) {
    return jsonError(error);
  }
}
