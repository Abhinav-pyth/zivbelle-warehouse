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
    const items = await listCustomers(q.get('search').trim());
    return NextResponse.json(serialize({ items }));
  } catch (error) {
    return jsonError(error);
  }
}
