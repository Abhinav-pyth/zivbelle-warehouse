import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { requireApiUser } from '@/lib/auth';
import { createFileAsset } from '@/lib/file-assets';
import { extensionForMime, loadSharp } from '@/lib/image-optimize';
import { auditSafe } from '@/lib/audit';
import { ApiError, jsonError } from '@/lib/http';

const MAX_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_DIMENSION = 1600;

/** Upload an expense bill. Images are resized and stored as WebP when sharp is available; PDFs are stored as-is. */
export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) throw new ApiError(422, 'Choose a bill file to upload.', 'VALIDATION_ERROR');
    if (file.size === 0) throw new ApiError(422, 'The chosen file is empty.', 'VALIDATION_ERROR');
    if (file.size > MAX_BYTES) throw new ApiError(422, 'Bill must be 5 MB or smaller.', 'VALIDATION_ERROR');

    const bytes = Buffer.from(await file.arrayBuffer());
    let data: Buffer;
    let mimeType: string;
    let fileName: string;

    if (IMAGE_TYPES.has(file.type)) {
      data = bytes;
      mimeType = file.type;
      fileName = `${randomUUID()}.${extensionForMime(file.type)}`;
      const sharp = await loadSharp();
      if (sharp) {
        try {
          data = await sharp(bytes)
            .rotate()
            .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 82 })
            .toBuffer();
          mimeType = 'image/webp';
          fileName = `${randomUUID()}.webp`;
        } catch {
          throw new ApiError(422, 'The image file could not be read. Choose a valid JPEG, PNG or WebP image.', 'VALIDATION_ERROR');
        }
      }
    } else if (file.type === 'application/pdf' && bytes.subarray(0, 5).toString('latin1') === '%PDF-') {
      data = bytes;
      mimeType = 'application/pdf';
      fileName = `${randomUUID()}.pdf`;
    } else {
      throw new ApiError(422, 'Upload a JPEG, PNG, WebP image or a PDF file.', 'VALIDATION_ERROR');
    }

    const asset = await createFileAsset({ fileName, mimeType, data: Uint8Array.from(data) });

    await auditSafe({ userId: user.id, action: 'EXPENSE_RECEIPT_UPLOADED', entityType: 'FILE_ASSET', entityId: asset.id, details: { fileName: asset.fileName } });
    return NextResponse.json({ url: `/api/files/${asset.id}`, name: file.name.slice(0, 200) });
  } catch (error) {
    return jsonError(error);
  }
}
