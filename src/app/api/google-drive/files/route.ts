import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { listGoogleDriveFiles } from '@/lib/google-drive';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const files = await listGoogleDriveFiles();
    return NextResponse.json(serialize({ items: files }));
  } catch (error) {
    return jsonError(error);
  }
}