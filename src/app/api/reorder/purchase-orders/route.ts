import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { createDraftPurchaseOrdersFromReorder } from '@/lib/purchase-orders';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';
import { can } from '@/lib/permissions';

const schema = z.object({
  periodDays: z.union([z.literal(30), z.literal(60), z.literal(90)]).default(30),
  variantIds: z.array(z.string().min(1)).min(1).max(200),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'reorder.manage' });
    if (!can(user.role, 'reorder.manage')) throw new Error('Forbidden');
    const body = schema.parse(await readJson(request));
    const results = await createDraftPurchaseOrdersFromReorder({ periodDays: body.periodDays, variantIds: body.variantIds }, user);
    for (const result of results) {
      await auditSafe({ userId: user.id, action: 'PURCHASE_ORDER_DRAFT_CREATED', entityType: 'PURCHASE_ORDER', entityId: result.id, details: { poNumber: result.poNumber, items: result.itemCount, totalAmount: result.totalAmount } });
    }
    return NextResponse.json(serialize({ purchaseOrders: results, message: `${results.length} draft purchase order(s) created.` }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
