import { NextResponse } from 'next/server';
import { ApiError, jsonError } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { verifyGstShareToken } from '@/lib/gst-share';
import { listCompanyDocuments } from '@/lib/company-documents';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const token = url.searchParams.get('token');
    if (!(await verifyGstShareToken(token))) {
      throw new ApiError(401, 'This share link is invalid or has been revoked.', 'INVALID_SHARE_TOKEN');
    }
    const result = await listCompanyDocuments('GST');
    return NextResponse.json(serialize({ items: result.items }));
  } catch (error) {
    return jsonError(error);
  }
}
