import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { getSetupStatus } from '@/lib/setup-checks';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const status = await getSetupStatus();
    return NextResponse.json(status, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    return jsonError(error);
  }
}