import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { productsTemplateCsv } from '@/lib/imports';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'products.read' });
    return new Response(productsTemplateCsv(), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="zivbelle-product-import-template.csv"',
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
