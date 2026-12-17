import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { deleteCompanyDocument, updateCompanyDocument } from '@/lib/company-documents';

const updateSchema = z.object({
  title: z.string().trim().min(2).max(150).optional(),
  category: z.string().trim().max(30).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request);
    const { id } = await params;
    const body = updateSchema.parse(await readJson(request));
    const doc = await updateCompanyDocument(id, {
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.category !== undefined ? { category: body.category } : {}),
      ...(body.description !== undefined ? { description: body.description ?? '' } : {}),
    }, user);
    return NextResponse.json(serialize({ document: doc }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request);
    const { id } = await params;
    return NextResponse.json(await deleteCompanyDocument(id, user));
  } catch (error) {
    return jsonError(error);
  }
}
