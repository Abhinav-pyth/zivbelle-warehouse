import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { mkdir, writeFile } from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError } from '@/lib/http';
import { receiptDir } from '@/lib/accounts';

const MAX_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_DIMENSION = 1600;

/** Upload an expense bill. Images are resized and stored as WebP; PDFs are stored as-is. */
export async function POST(request: Request) {
  try {
    await requireApiUser(request, { permission: 'reports.financial' });
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) throw new ApiError(422, 'Choose a bill file to upload.', 'VALIDATION_ERROR');
    if (file.size === 0) throw new ApiError(422, 'The chosen file is empty.', 'VALIDATION_ERROR');
    if (file.size > MAX_BYTES) throw new ApiError(422, 'Bill must be 5 MB or smaller.', 'VALIDATION_ERROR');

    const dir = receiptDir();
    await mkdir(dir, { recursive: true });
    const bytes = Buffer.from(await file.arrayBuffer());
    let storedName: string;

    if (IMAGE_TYPES.has(file.type)) {
      let optimised: Buffer;
      try {
        optimised = await sharp(bytes)
          .rotate()
          .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 82 })
          .toBuffer();
      } catch {
        throw new ApiError(422, 'The image file could not be read. Choose a valid JPEG, PNG or WebP image.', 'VALIDATION_ERROR');
      }
      storedName = `${randomUUID()}.webp`;
      await writeFile(path.join(dir, storedName), optimised);
    } else if (file.type === 'application/pdf' && bytes.subarray(0, 5).toString('latin1') === '%PDF-') {
      storedName = `${randomUUID()}.pdf`;
      await writeFile(path.join(dir, storedName), bytes);
    } else {
      throw new ApiError(422, 'Upload a JPEG, PNG, WebP image or a PDF file.', 'VALIDATION_ERROR');
    }

    return NextResponse.json({ url: `/api/expenses/receipt/${storedName}`, name: file.name.slice(0, 200) });
  } catch (error) {
    return jsonError(error);
  }
}
