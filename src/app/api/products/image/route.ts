import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { mkdir, writeFile } from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_DIMENSION = 1600;

export async function POST(request: Request) {
  try {
    await requireApiUser(request, { permission: 'products.write' });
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

    const name = `${randomUUID()}.webp`;
    const dir = path.join(process.cwd(), 'public', 'uploads', 'products');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, name), optimised);
    return NextResponse.json({ url: `/uploads/products/${name}` });
  } catch (error) {
    return jsonError(error);
  }
}
