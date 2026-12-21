import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError } from '@/lib/http';
import { getInvoice } from '@/lib/invoices';
import { generateSalesInvoicePdf } from '@/lib/documents';
import { getCompanyInfo } from '@/lib/app-config-server';
import { slugSafeFileName } from '@/lib/utils';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const invoice = await getInvoice(id);
    if (!invoice) throw new ApiError(404, 'Invoice not found.', 'INVOICE_NOT_FOUND');
    const company = await getCompanyInfo();
    const pdf = await generateSalesInvoicePdf(invoice, company);
    return new Response(Buffer.from(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${slugSafeFileName(invoice.invoiceNumber)}-invoice.pdf"`,
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
