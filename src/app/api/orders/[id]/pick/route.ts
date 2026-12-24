import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { pickOrderItem } from '@/lib/orders';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';
import { formatLocation } from '@/lib/location';

const schema = z.object({ sku: z.string().trim().min(1).max(100), quantity: z.number().int().min(1).max(1000).optional(), idempotencyKey: z.string().trim().max(150).optional() });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'orders.pick' });
    const { id } = await params;
    const body = schema.parse(await readJson(request));
    const order = await pickOrderItem(id, body.sku, user, body.quantity ?? 1, body.idempotencyKey);
    const item = order.items.find((i) => [i.variant.sku, i.variant.barcodeValue, i.skuSnapshot].includes(body.sku));
    const pickLocation = formatLocation(item?.variant.location);
    await auditSafe({ userId: user.id, action: 'ORDER_PICK_SCAN', entityType: 'ORDER', entityId: id, details: { sku: body.sku, quantity: body.quantity ?? 1, status: order.status } });
    return NextResponse.json(serialize({
      order,
      message: order.status === 'PICKED'
        ? `All items picked. Order ${order.orderNumber} is ready for packing.${pickLocation ? ` Pick location: ${pickLocation}.` : ''}`
        : `Correct item: ${item?.skuSnapshot ?? body.sku}. Picked ${item?.pickedQty ?? 0} of ${item?.quantity ?? 0}.${pickLocation ? ` Pick location: ${pickLocation}.` : ''}`,
    }));
  } catch (error) {
    return jsonError(error);
  }
}
