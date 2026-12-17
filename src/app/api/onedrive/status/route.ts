import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { getOnedriveStatus } from '@/lib/onedrive';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    return NextResponse.json(await getOnedriveStatus());
  } catch (error) {
    return jsonError(error);
  }
}
