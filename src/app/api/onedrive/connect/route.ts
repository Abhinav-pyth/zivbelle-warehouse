import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { ONEDRIVE_STATE_COOKIE, onedriveAuthorizeUrl, onedriveConfigured } from '@/lib/onedrive';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const origin = new URL(request.url).origin;
    if (!onedriveConfigured()) {
      return NextResponse.redirect(new URL('/settings?tab=backups&onedrive=error&message=Set+ONEDRIVE_CLIENT_ID+and+ONEDRIVE_CLIENT_SECRET+in+.env+first.', origin));
    }
    const state = randomBytes(24).toString('hex');
    const res = NextResponse.redirect(onedriveAuthorizeUrl(state));
    res.cookies.set(ONEDRIVE_STATE_COOKIE, state, {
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
