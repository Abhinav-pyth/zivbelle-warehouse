import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { auditSafe } from '@/lib/audit';
import { completeGoogleDriveConnect, GOOGLE_DRIVE_STATE_COOKIE } from '@/lib/google-drive';

export const dynamic = 'force-dynamic';

function settingsRedirect(request: Request, params: Record<string, string>) {
  const url = new URL('/settings', new URL(request.url).origin);
  url.searchParams.set('tab', 'backups');
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return NextResponse.redirect(url);
}

export async function GET(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const url = new URL(request.url);
    const store = await cookies();
    const expectedState = store.get(GOOGLE_DRIVE_STATE_COOKIE)?.value;
    const state = url.searchParams.get('state') ?? '';
    const error = url.searchParams.get('error');
    const errorDescription = url.searchParams.get('error_description') ?? '';

    const fail = (message: string) => {
      const res = settingsRedirect(request, { googleDrive: 'error', message });
      res.cookies.set(GOOGLE_DRIVE_STATE_COOKIE, '', { path: '/', maxAge: 0 });
      return res;
    };

    if (error) {
      return fail(error === 'access_denied' ? 'Google Drive sign-in was cancelled.' : errorDescription.slice(0, 200) || 'Google sign-in failed.');
    }
    if (!expectedState || !state || state !== expectedState) {
      return fail('Google Drive sign-in expired or did not match. Try Connect Google Drive again.');
    }
    const code = url.searchParams.get('code');
    if (!code) return fail('Google did not return an approval code. Try again.');

    const result = await completeGoogleDriveConnect(code, user.id);
    await auditSafe({ userId: user.id, action: 'GOOGLE_DRIVE_CONNECTED', entityType: 'GOOGLE_DRIVE', details: { accountEmail: result.accountEmail, folder: result.folder } });
    const res = settingsRedirect(request, { googleDrive: 'connected' });
    res.cookies.set(GOOGLE_DRIVE_STATE_COOKIE, '', { path: '/', maxAge: 0 });
    return res;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not connect Google Drive.';
    try {
      return settingsRedirect(request, { googleDrive: 'error', message: message.slice(0, 240) });
    } catch {
      return jsonError(error);
    }
  }
}