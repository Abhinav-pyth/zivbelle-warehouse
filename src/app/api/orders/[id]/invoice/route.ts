import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError } from '@/lib/http';
import { orderInclude } from '@/lib/orders';
import { generateGstInvoicePdf } from '@/lib/documents';
import { slugSafeFileName } from '@/lib/utils';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiUser(request, { permission: 'orders.read' });
    const { id } = await params;
    const order = await prisma.order.findUnique({ where: { id }, include: orderInclude });
    if (!order) throw new ApiError(404, 'Order not found.', 'ORDER_NOT_FOUND');
    const pdf = await generateGstInvoicePdf(order);
    return new Response(Buffer.from(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${slugSafeFileName(order.orderNumber)}-gst-invoice.pdf"`,
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
