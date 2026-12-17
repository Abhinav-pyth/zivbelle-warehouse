import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { auditSafe } from '@/lib/audit';
import { completeOnedriveConnect, ONEDRIVE_STATE_COOKIE } from '@/lib/onedrive';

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
    const expectedState = store.get(ONEDRIVE_STATE_COOKIE)?.value;
    const state = url.searchParams.get('state') ?? '';
    const error = url.searchParams.get('error');
    const errorDescription = url.searchParams.get('error_description') ?? '';

    const fail = (message: string) => {
      const res = settingsRedirect(request, { onedrive: 'error', message });
      res.cookies.set(ONEDRIVE_STATE_COOKIE, '', { path: '/', maxAge: 0 });
      return res;
    };

    if (error) {
      return fail(error === 'access_denied' ? 'OneDrive sign-in was cancelled.' : errorDescription.slice(0, 200) || 'Microsoft sign-in failed.');
    }
    if (!expectedState || !state || state !== expectedState) {
      return fail('OneDrive sign-in expired or did not match. Try Connect OneDrive again.');
    }
    const code = url.searchParams.get('code');
    if (!code) return fail('Microsoft did not return an approval code. Try again.');

    const result = await completeOnedriveConnect(code, user.id);
    await auditSafe({ userId: user.id, action: 'ONEDRIVE_CONNECTED', entityType: 'ONEDRIVE', details: { accountEmail: result.accountEmail, folder: result.folder } });
    const res = settingsRedirect(request, { onedrive: 'connected' });
    res.cookies.set(ONEDRIVE_STATE_COOKIE, '', { path: '/', maxAge: 0 });
    return res;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not connect OneDrive.';
    try {
      return settingsRedirect(request, { onedrive: 'error', message: message.slice(0, 240) });
    } catch {
      return jsonError(error);
    }
  }
}
