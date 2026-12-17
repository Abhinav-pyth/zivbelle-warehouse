import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { getCompanyDocumentFile } from '@/lib/company-documents';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiUser(request);
    const { id } = await params;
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
