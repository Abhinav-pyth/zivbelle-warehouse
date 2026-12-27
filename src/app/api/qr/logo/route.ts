import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { createFileAsset, deleteFileAsset } from '@/lib/file-assets';
import { extensionForMime, loadSharp } from '@/lib/image-optimize';
import { ApiError, jsonError } from '@/lib/http';
import { auditSafe } from '@/lib/audit';

const MAX_BYTES = 2 * 1024 * 1024;
const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

async function logoFileId() {
  const row = await prisma.setting.findUnique({ where: { key: 'qr_logo_file_id' } });
  const value = (row?.value ?? {}) as { id?: string };
  return value.id ?? null;
}

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'qr.manage' });
    const id = await logoFileId();
    return NextResponse.json({ url: id ? `/api/files/${id}` : null });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'qr.manage' });
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) throw new ApiError(422, 'Choose an image file.', 'INVALID_FILE');
    if (!ALLOWED.has(file.type)) throw new ApiError(422, 'Only JPEG, PNG, WebP or GIF images are allowed.', 'INVALID_FILE');
    if (file.size > MAX_BYTES) throw new ApiError(422, 'Image must be 2 MB or smaller.', 'INVALID_FILE');

    const oldId = await logoFileId();
    const bytes = Buffer.from(await file.arrayBuffer());
    let data: Buffer = bytes;
    let mimeType = file.type;
    let extension = extensionForMime(file.type);
    const sharp = await loadSharp();
    if (sharp) {
      try {
        data = await sharp(bytes).rotate().resize({ width: 256, height: 256, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
        mimeType = 'image/png';
        extension = 'png';
      } catch {
        // Keep the original image if resizing fails.
      }
    }
    const asset = await createFileAsset({ fileName: `${randomUUID()}.${extension}`, mimeType, data: Uint8Array.from(data) });
    await prisma.setting.upsert({
      where: { key: 'qr_logo_file_id' },
      create: { key: 'qr_logo_file_id', value: { id: asset.id } },
      update: { value: { id: asset.id } },
    });
    if (oldId) await deleteFileAsset(oldId);
    await auditSafe({ userId: user.id, action: 'QR_LOGO_UPLOADED', entityType: 'FILE_ASSET', entityId: asset.id });
    return NextResponse.json({ url: `/api/files/${asset.id}` });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'qr.manage' });
    const oldId = await logoFileId();
    await prisma.setting.deleteMany({ where: { key: 'qr_logo_file_id' } });
    if (oldId) await deleteFileAsset(oldId);
    await auditSafe({ userId: user.id, action: 'QR_LOGO_REMOVED', entityType: 'SETTING', entityId: 'qr_logo_file_id' });
    return NextResponse.json({ url: null });
  } catch (error) {
    return jsonError(error);
  }
}
