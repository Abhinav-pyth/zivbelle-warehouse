import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError, parseSearchParams } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { DEFAULT_SEARCH_LIMIT, globalSearch } from '@/lib/search';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiUser(request);
    const params = parseSearchParams(request.url);
    const q = params.get('q') ?? '';
    const limitParam = Number(params.get('limit'));
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? limitParam : DEFAULT_SEARCH_LIMIT;
    const { groups } = await globalSearch(q, limit);
    return NextResponse.json(serialize({ groups }));
  } catch (error) {
    return jsonError(error);
  }
}
