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
    const items = await listContacts(q.get('search'));
    return NextResponse.json(serialize({ items }));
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
