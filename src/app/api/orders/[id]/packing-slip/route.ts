import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError } from '@/lib/http';
import { orderInclude } from '@/lib/orders';
import { generatePackingSlipPdf } from '@/lib/documents';
import { slugSafeFileName } from '@/lib/utils';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiUser(request, { permission: 'orders.read' });
    const { id } = await params;
    const order = await prisma.order.findUnique({ where: { id }, include: orderInclude });
    if (!order) throw new ApiError(404, 'Order not found.', 'ORDER_NOT_FOUND');
    if (['NEW', 'CANCELLED'].includes(order.status)) {
      throw new ApiError(409, 'A packing slip is available after the order is reserved and being picked.', 'INVALID_ORDER_STATUS');
    }
    const pdf = await generatePackingSlipPdf(order);
    return new Response(Buffer.from(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${slugSafeFileName(order.orderNumber)}-packing-slip.pdf"`,
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
