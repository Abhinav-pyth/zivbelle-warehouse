import { NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson, parseSearchParams } from '@/lib/http';
import { saveShipmentDetails } from '@/lib/orders';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

const shipmentSelect = {
  id: true, orderId: true, courier: true, awbNumber: true, trackingStatus: true,
  labelFileName: true, labelMimeType: true, labelSizeBytes: true, labelUploadedAt: true, createdAt: true, updatedAt: true,
  order: {
    select: {
      id: true, orderNumber: true, externalOrderId: true, status: true, paymentStatus: true, totalAmount: true, courier: true, awbNumber: true,
      channel: { select: { name: true } },
      customer: { select: { name: true, city: true, state: true, pincode: true } },
    },
  },
} satisfies Prisma.ShipmentSelect;

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'shipping.read' });
    const q = parseSearchParams(request.url);
    const search = q.get('search').trim();
    const where: Prisma.ShipmentWhereInput = search
      ? {
          OR: [
            { awbNumber: { contains: search, mode: 'insensitive' } },
            { courier: { contains: search, mode: 'insensitive' } },
            { order: { orderNumber: { contains: search, mode: 'insensitive' } } },
            { order: { externalOrderId: { contains: search, mode: 'insensitive' } } },
            { order: { customer: { name: { contains: search, mode: 'insensitive' } } } },
          ],
        }
      : {};
    const page = Math.max(1, Number(q.get('page') || 1));
    const pageSize = Math.min(200, Math.max(1, Number(q.get('pageSize') || 200)));
    const [shipments, total] = await Promise.all([
      prisma.shipment.findMany({ where, select: shipmentSelect, orderBy: { createdAt: 'desc' }, take: pageSize, skip: (page - 1) * pageSize }),
      prisma.shipment.count({ where }),
    ]);
    const items = shipments.map((s) => ({ ...s, hasUploadedLabel: Boolean(s.labelFileName) }));
    return NextResponse.json(serialize({ items, total, page, pageSize, totalPages: Math.ceil(total / pageSize) }));
  } catch (error) {
    return jsonError(error);
  }
}

const schema = z.object({
  orderId: z.string().min(1),
  courier: z.string().trim().min(2).max(80),
  awbNumber: z.string().trim().min(4).max(80),
});

/** Save courier and AWB details entered by the user. The app never generates an AWB. */
export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'shipping.upload' });
    const body = schema.parse(await readJson(request));
    const shipment = await saveShipmentDetails(body.orderId, { courier: body.courier, awbNumber: body.awbNumber }, user);
    await auditSafe({
      userId: user.id, action: 'SHIPMENT_SAVED', entityType: 'SHIPMENT', entityId: shipment.id,
      details: { orderId: body.orderId, courier: body.courier, awbNumber: body.awbNumber },
    });
    return NextResponse.json({ shipment: { id: shipment.id, orderId: shipment.orderId, courier: shipment.courier, awbNumber: shipment.awbNumber, trackingStatus: shipment.trackingStatus }, message: 'Shipment details saved.' }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
