import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { ordersTemplateCsv } from '@/lib/imports';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'orders.read' });
    return new Response(ordersTemplateCsv(), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="zivbelle-order-import-template.csv"',
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
