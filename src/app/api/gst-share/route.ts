import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError } from '@/lib/http';
import { serialize } from '@/lib/utils';
import {
  buildShareUrl,
  createGstShareLink,
  getGstShareLink,
  revokeGstShareLink,
} from '@/lib/gst-share';

export const dynamic = 'force-dynamic';

function canManage(role: string) {
  return role === 'ADMIN' || role === 'WAREHOUSE_MANAGER';
}

export async function GET(request: Request) {
  try {
    const user = await requireApiUser(request);
    if (!canManage(user.role)) throw new ApiError(403, 'Only an administrator or warehouse manager can manage GST share links.', 'FORBIDDEN');
    const link = await getGstShareLink();
    if (!link) return NextResponse.json(serialize({ active: false, url: null, createdAt: null }));
    return NextResponse.json(serialize({ active: true, url: buildShareUrl(link.token), createdAt: link.createdAt }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request);
    if (!canManage(user.role)) throw new ApiError(403, 'Only an administrator or warehouse manager can manage GST share links.', 'FORBIDDEN');
    const link = await createGstShareLink(user.id);
    return NextResponse.json(serialize({ active: true, url: buildShareUrl(link.token), createdAt: link.createdAt }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireApiUser(request);
    if (!canManage(user.role)) throw new ApiError(403, 'Only an administrator or warehouse manager can manage GST share links.', 'FORBIDDEN');
    await revokeGstShareLink(user.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
