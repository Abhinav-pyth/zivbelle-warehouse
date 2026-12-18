import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import sharp from 'sharp';
import { requireApiUser } from '@/lib/auth';
import { createFileAsset } from '@/lib/file-assets';
import { auditSafe } from '@/lib/audit';
import { jsonError } from '@/lib/http';

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_DIMENSION = 1600;

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'products.write' });
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) throw new Error('Choose an image file.');
    if (!ALLOWED.has(file.type)) throw new Error('Only JPEG, PNG, WebP or GIF images are allowed.');
    if (file.size > MAX_BYTES) throw new Error('Image must be 5 MB or smaller.');

    const bytes = Buffer.from(await file.arrayBuffer());
    const optimised = await sharp(bytes)
      .rotate()
      .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();

    const asset = await createFileAsset({
      fileName: `${randomUUID()}.webp`,
      mimeType: 'image/webp',
      data: Uint8Array.from(optimised),
    });
    await auditSafe({ userId: user.id, action: 'PRODUCT_IMAGE_UPLOADED', entityType: 'FILE_ASSET', entityId: asset.id, details: { fileName: asset.fileName } });
    return NextResponse.json({ url: `/api/files/${asset.id}` });
  } catch (error) {
    return jsonError(error);
  }
}