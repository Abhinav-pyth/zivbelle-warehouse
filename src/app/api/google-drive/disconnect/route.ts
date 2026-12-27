import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { auditSafe } from '@/lib/audit';
import { disconnectGoogleDrive } from '@/lib/google-drive';

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const result = await disconnectGoogleDrive();
    await auditSafe({ userId: user.id, action: 'GOOGLE_DRIVE_DISCONNECTED', entityType: 'GOOGLE_DRIVE' });
    return NextResponse.json({
      ok: true,
      message: result.viaEnvToken
        ? 'Saved Google Drive connection removed. GOOGLE_REFRESH_TOKEN is still set in .env and keeps Google Drive connected.'
        : 'Google Drive disconnected. Backups stay on this computer.',
    });
  } catch (error) {
    return jsonError(error);
  }
}