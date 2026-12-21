import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError, parseSearchParams } from '@/lib/http';
import { listCustomers } from '@/lib/customers';
import { serialize } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'customers.read' });
    const q = parseSearchParams(request.url);
    const search = q.get('search').trim();
    const page = q.int('page', 1, 1, 100000);
    const pageSize = q.int('pageSize', 25, 1, 100);
    const result = await listCustomers({ search, page, pageSize });
    return NextResponse.json(serialize(result));
  } catch (error) {
    return jsonError(error);
  }
}
