import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError } from '@/lib/http';
import { parseTabularFile } from '@/lib/tabular';
import { importProducts } from '@/lib/imports';
import { auditSafe } from '@/lib/audit';

export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'products.write' });
    const form = await request.formData();
    const file = form.get('file');
    if (!file || typeof file === 'string') throw new ApiError(422, 'Attach a CSV or XLSX file in the "file" field.', 'FILE_REQUIRED');
    if (file.size > 5 * 1024 * 1024) throw new ApiError(413, 'File is larger than 5 MB.', 'FILE_TOO_LARGE');
    let parsed: { rows: Record<string, string>[]; rowCount: number };
    try {
      parsed = await parseTabularFile(file);
    } catch (e) {
      throw new ApiError(422, e instanceof Error ? e.message : 'Could not read the file.', 'BAD_FILE');
    }
    const result = await importProducts(parsed.rows, user);
    await auditSafe({
      userId: user.id,
      action: 'PRODUCTS_IMPORTED',
      entityType: 'PRODUCT',
      details: { file: file.name, totalRows: result.totalRows, createdProducts: result.createdProducts, createdVariants: result.createdVariants, errors: result.errors.length },
    });
    return NextResponse.json(result, { status: result.errors.length && result.createdVariants === 0 ? 422 : 200 });
  } catch (error) {
    return jsonError(error);
  }
}
