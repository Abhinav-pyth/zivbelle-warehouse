import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { deleteInvoicePayment } from '@/lib/invoices';
import { serialize } from '@/lib/utils';

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const invoice = await deleteInvoicePayment(id, user);
    return NextResponse.json(serialize({ ok: true, invoiceId: invoice.id }));
  } catch (error) {
    return jsonError(error);
  }
}
