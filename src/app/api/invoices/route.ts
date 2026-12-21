import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError, parseSearchParams, readJson } from '@/lib/http';
import { createInvoice, listInvoices } from '@/lib/invoices';
import { invoiceBodySchema } from '@/lib/invoice-schemas';
import { serialize } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'reports.financial' });
    const q = parseSearchParams(request.url);
    const page = q.int('page', 1, 1, 100000);
    const pageSize = q.int('pageSize', 25, 1, 100);
    const data = await listInvoices({ search: q.get('search'), state: q.get('state'), page, pageSize });
    return NextResponse.json(serialize(data));
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const body = invoiceBodySchema.parse(await readJson(request));
    const invoice = await createInvoice(body, user);
    return NextResponse.json(serialize({ invoice }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
