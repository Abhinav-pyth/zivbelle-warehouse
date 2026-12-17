import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { deleteContact, updateContact } from '@/lib/contacts';

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request);
    const { id } = await params;
    const contact = await updateContact(id, await readJson(request), user);
    return NextResponse.json(serialize({ contact }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request);
    const { id } = await params;
    return NextResponse.json(await deleteContact(id, user));
  } catch (error) {
    return jsonError(error);
  }
}
