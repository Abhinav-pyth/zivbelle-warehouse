import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { deleteInvoice, getInvoice, updateInvoice } from '@/lib/invoices';
import { serialize } from '@/lib/utils';
import { invoiceBodySchema } from '@/lib/invoice-schemas';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const invoice = await getInvoice(id);
    if (!invoice) throw new ApiError(404, 'Invoice not found.', 'INVOICE_NOT_FOUND');
    return NextResponse.json(serialize({ invoice }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const body = invoiceBodySchema.parse(await readJson(request));
    const invoice = await updateInvoice(id, body, user);
    return NextResponse.json(serialize({ invoice }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const result = await deleteInvoice(id, user);
    return NextResponse.json(serialize(result));
  } catch (error) {
    return jsonError(error);
  }
}
