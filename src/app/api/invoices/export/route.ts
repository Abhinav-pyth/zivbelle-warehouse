import { requireApiUser } from '@/lib/auth';
import { jsonError, parseSearchParams } from '@/lib/http';
import { dateStamp } from '@/lib/numbering';
import { invoicesToCsv, listInvoices } from '@/lib/invoices';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'reports.financial' });
    const q = parseSearchParams(request.url);
    const { items } = await listInvoices({ search: q.get('search'), state: q.get('state') });
    const csv = '\uFEFF' + invoicesToCsv(items);
    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="invoices-${dateStamp()}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
