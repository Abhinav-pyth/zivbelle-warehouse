import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { auditSafe } from '@/lib/audit';
import { disconnectOnedrive } from '@/lib/onedrive';

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const result = await disconnectOnedrive();
    await auditSafe({ userId: user.id, action: 'ONEDRIVE_DISCONNECTED', entityType: 'ONEDRIVE' });
    return NextResponse.json({
      ok: true,
      message: result.viaEnvToken
        ? 'Saved OneDrive connection removed. ONEDRIVE_REFRESH_TOKEN is still set in .env and keeps OneDrive connected.'
        : 'OneDrive disconnected. Backups stay on this computer.',
    });
  } catch (error) {
    return jsonError(error);
  }
}
