import { ApiError, jsonError } from '@/lib/http';
import { getCompanyDocumentFile } from '@/lib/company-documents';
import { prisma } from '@/lib/db';
import { verifyGstShareToken } from '@/lib/gst-share';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const url = new URL(request.url);
    const token = url.searchParams.get('token');
    if (!(await verifyGstShareToken(token))) {
      throw new ApiError(401, 'This share link is invalid or has been revoked.', 'INVALID_SHARE_TOKEN');
    }
    const { id } = await params;
    const meta = await prisma.companyDocument.findUnique({ where: { id }, select: { category: true } });
    if (!meta || meta.category !== 'GST') {
      throw new ApiError(404, 'Document not found.', 'DOCUMENT_NOT_FOUND');
    }
    const file = await getCompanyDocumentFile(id);
    const inline = file.mimeType === 'application/pdf' || file.mimeType.startsWith('image/');
    const safeName = file.fileName.replace(/["\r\n]/g, '_');
    return new Response(new Uint8Array(file.data), {
      headers: {
        'Content-Type': file.mimeType,
        'Content-Length': String(file.data.length),
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${safeName}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
