import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, parseSearchParams } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { listCompanyDocuments, uploadCompanyDocument } from '@/lib/company-documents';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiUser(request);
    const q = parseSearchParams(request.url);
    const category = q.get('category').trim() || undefined;
    const page = Math.max(1, Number(q.get('page') || 1));
    const pageSize = [25, 50, 100].includes(Number(q.get('pageSize'))) ? Number(q.get('pageSize')) : 25;
    const result = await listCompanyDocuments({ category: category as never, search: q.get('search'), page, pageSize });
    return NextResponse.json(serialize({ items: result.items, total: result.total, page: result.page, pageSize: result.pageSize, totalPages: result.totalPages }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request);
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) throw new ApiError(422, 'Choose a file to upload.', 'VALIDATION_ERROR');
    const bytes = Buffer.from(await file.arrayBuffer());
    const doc = await uploadCompanyDocument({
      bytes,
      fileName: file.name || 'document',
      title: String(form.get('title') ?? ''),
      category: String(form.get('category') ?? 'OTHER'),
      description: String(form.get('description') ?? ''),
    }, user);
    return NextResponse.json(serialize({ document: doc }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
