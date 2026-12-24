import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError } from '@/lib/http';
import { prisma } from '@/lib/db';
import { generatePurchaseOrderPdf } from '@/lib/documents';
import { getCompanyInfo } from '@/lib/app-config-server';
import { slugSafeFileName } from '@/lib/utils';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiUser(request, { permission: 'reorder.read' });
    const { id } = await params;
    const po = await prisma.purchaseOrder.findUnique({
      where: { id },
      include: {
        supplier: { select: { name: true, contactPerson: true, phone: true, email: true, gstin: true, address: true } },
        createdBy: { select: { name: true } },
        approvedBy: { select: { name: true } },
        items: {
          include: {
            variant: {
              select: {
                sku: true,
                product: { select: { name: true } },
                colour: { select: { name: true } },
                size: { select: { label: true } },
              },
            },
          },
        },
      },
    });
    if (!po) throw new ApiError(404, 'Purchase order not found.', 'NOT_FOUND');
    const company = await getCompanyInfo();
    const pdf = await generatePurchaseOrderPdf(po, company);
    return new Response(Buffer.from(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${slugSafeFileName(po.poNumber)}-purchase-order.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
