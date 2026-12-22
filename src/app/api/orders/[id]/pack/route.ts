import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { packOrderItem } from '@/lib/orders';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

const schema = z.object({ sku: z.string().trim().min(1).max(100), quantity: z.number().int().min(1).max(1000).optional(), idempotencyKey: z.string().trim().max(150).optional() });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'orders.pack' });
    const { id } = await params;
    const body = schema.parse(await readJson(request));
    const order = await packOrderItem(id, body.sku, user, body.quantity ?? 1, body.idempotencyKey);
    const item = order.items.find((i) => [i.variant.sku, i.variant.barcodeValue, i.skuSnapshot].includes(body.sku));
    await auditSafe({ userId: user.id, action: 'ORDER_PACK_SCAN', entityType: 'ORDER', entityId: id, details: { sku: body.sku, quantity: body.quantity ?? 1, status: order.status } });
    return NextResponse.json(serialize({
      order,
      message: order.status === 'PACKED'
        ? `Packing complete. Order ${order.orderNumber} is packed and ready for dispatch.`
        : `Correct item: ${item?.skuSnapshot ?? body.sku}. Packed ${item?.packedQty ?? 0} of ${item?.quantity ?? 0}.`,
    }));
  } catch (error) {
    return jsonError(error);
  }
}
