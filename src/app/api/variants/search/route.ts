import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError, parseSearchParams } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { searchVariants, VARIANT_SEARCH_LIMIT } from '@/lib/variant-search';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'orders.read' });
    const params = parseSearchParams(request.url);
    const q = params.get('q') ?? '';
    const limitParam = Number(params.get('limit'));
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(VARIANT_SEARCH_LIMIT, limitParam) : VARIANT_SEARCH_LIMIT;
    const items = await searchVariants(q, limit);
    return NextResponse.json(serialize({ items }));
  } catch (error) {
    return jsonError(error);
  }
}
