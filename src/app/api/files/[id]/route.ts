import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError } from '@/lib/http';
import { decodeFileData, getFileAssetBytes } from '@/lib/file-assets';

export const dynamic = 'force-dynamic';

const CACHE_CONTROL = 'private, max-age=31536000, immutable';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiUser(request);
    const { id } = await params;
    const etag = `"${id}"`;

    if (request.headers.get('if-none-match') === etag) {
      const exists = await prisma.fileAsset.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!exists) throw new ApiError(404, 'File not found.', 'NOT_FOUND');
      return new NextResponse(null, {
        status: 304,
        headers: { ETag: etag, 'Cache-Control': CACHE_CONTROL },
      });
    }

    const asset = await prisma.fileAsset.findUnique({
      where: { id },
      select: { fileName: true, mimeType: true, data: true, encoding: true, storage: true, r2Key: true },
    });
    if (!asset) throw new ApiError(404, 'File not found.', 'NOT_FOUND');

    const bytes = await getFileAssetBytes(asset);

    return new NextResponse(Uint8Array.from(bytes), {
      headers: {
        'Content-Type': asset.mimeType,
        'Content-Disposition': `inline; filename="${asset.fileName.replace(/"/g, '')}"`,
        'Content-Length': String(bytes.byteLength),
        ETag: etag,
        'Cache-Control': CACHE_CONTROL,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
