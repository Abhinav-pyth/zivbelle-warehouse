import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { getMarketplaceSyncStatus } from '@/lib/marketplace-sync';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'integrations.manage', roles: ['ADMIN'] });
    const items = await getMarketplaceSyncStatus();
    return NextResponse.json(serialize({ items }));
  } catch (error) {
    return jsonError(error);
  }
}