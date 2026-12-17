import { NextResponse } from 'next/server';
import { readFile } from 'fs/promises';
import path from 'path';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError } from '@/lib/http';
import { RECEIPT_NAME, receiptDir } from '@/lib/accounts';

/** Download or view an expense bill. Requires the financial reports permission. */
export async function GET(request: Request, { params }: { params: Promise<{ name: string }> }) {
  try {
    await requireApiUser(request, { permission: 'reports.financial' });
    const { name } = await params;
    if (!RECEIPT_NAME.test(name)) throw new ApiError(404, 'Bill not found.', 'NOT_FOUND');
    let bytes: Buffer;
    try {
      bytes = await readFile(path.join(receiptDir(), name));
    } catch {
      throw new ApiError(404, 'Bill not found.', 'NOT_FOUND');
    }
    const isPdf = name.endsWith('.pdf');
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        'Content-Type': isPdf ? 'application/pdf' : 'image/webp',
        'Content-Disposition': `inline; filename="${name}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
