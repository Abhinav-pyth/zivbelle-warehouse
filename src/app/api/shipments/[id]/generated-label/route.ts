import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError } from '@/lib/http';
import { generateShippingLabelPdf } from '@/lib/barcode';
import { orderInclude } from '@/lib/orders';
import { slugSafeFileName } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

/** Generated 100 mm x 150 mm courier label from the real courier/AWB details saved by the user. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'shipping.read' });
    const { id } = await params;
    const shipment = await prisma.shipment.findUnique({ where: { id }, include: { order: { include: orderInclude } } });
    if (!shipment) throw new ApiError(404, 'Shipment not found.', 'SHIPMENT_NOT_FOUND');
    const order = shipment.order;
    let pdf: Uint8Array;
    try {
      pdf = await generateShippingLabelPdf({
        orderNumber: order.orderNumber,
        externalOrderId: order.externalOrderId,
        courier: shipment.courier,
        awbNumber: shipment.awbNumber,
        createdAt: shipment.createdAt,
        customerName: order.customer.name,
        addressLine1: order.customer.addressLine1,
        addressLine2: order.customer.addressLine2,
        city: order.customer.city,
        state: order.customer.state,
        pincode: order.customer.pincode,
        phone: order.customer.phone,
        paymentStatus: order.paymentStatus,
        totalAmount: Number(order.totalAmount),
        items: order.items.map((i) => ({ name: i.productNameSnapshot, sku: i.skuSnapshot, quantity: i.quantity })),
      });
    } catch (e) {
      throw new ApiError(422, e instanceof Error ? e.message : 'Could not generate the shipping label.', 'LABEL_ERROR');
    }
    await auditSafe({ userId: user.id, action: 'SHIPPING_LABEL_PRINTED', entityType: 'SHIPMENT', entityId: id, details: { awbNumber: shipment.awbNumber, orderNumber: order.orderNumber } });
    const download = new URL(request.url).searchParams.get('download') === '1';
    return new Response(Buffer.from(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${slugSafeFileName(order.orderNumber)}-courier-label-100x150mm.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
