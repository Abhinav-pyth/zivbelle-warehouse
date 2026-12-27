import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { GOOGLE_DRIVE_STATE_COOKIE, googleDriveAuthorizeUrl, googleDriveConfigured } from '@/lib/google-drive';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const origin = new URL(request.url).origin;
    if (!googleDriveConfigured()) {
      return NextResponse.redirect(new URL('/settings?tab=backups&googleDrive=error&message=Set+GOOGLE_CLIENT_ID+and+GOOGLE_CLIENT_SECRET+in+.env+first.', origin));
    }
    const state = randomBytes(24).toString('hex');
    const res = NextResponse.redirect(googleDriveAuthorizeUrl(state));
    res.cookies.set(GOOGLE_DRIVE_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: (process.env.APP_URL ?? '').startsWith('https://'),
      path: '/',
      maxAge: 600,
    });
    return res;
  } catch (error) {
    return jsonError(error);
  }
}