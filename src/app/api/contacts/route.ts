import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError, parseSearchParams, readJson } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { createContact, listContacts } from '@/lib/contacts';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiUser(request);
    const q = parseSearchParams(request.url);
    const page = Math.max(1, Number(q.get('page') || 1));
    const pageSize = [25, 50, 100].includes(Number(q.get('pageSize'))) ? Number(q.get('pageSize')) : 25;
    const result = await listContacts({ search: q.get('search'), page, pageSize });
    return NextResponse.json(serialize({ items: result.items, total: result.total, page: result.page, pageSize: result.pageSize, totalPages: result.totalPages }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request);
    const contact = await createContact(await readJson(request), user);
    return NextResponse.json(serialize({ contact }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
