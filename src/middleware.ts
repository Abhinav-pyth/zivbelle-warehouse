import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

const SESSION_COOKIE = 'ziv_session';

export function middleware(request: NextRequest) {
  const requestId = request.headers.get('x-request-id') ?? crypto.randomUUID();
  const correlationId = request.headers.get('x-correlation-id') ?? requestId;
  const { pathname } = request.nextUrl;
  const host = request.headers.get('host') ?? request.nextUrl.host;
  const proto = request.headers.get('x-forwarded-proto') ?? 'http';
  const origin = `${proto}://${host}`;

  // Leave API routes, static assets and public share links alone; they handle their own concerns.
  if (pathname.startsWith('/api/') || pathname.startsWith('/_next/') || pathname.startsWith('/favicon') || pathname === '/robots.txt' || pathname.startsWith('/share/')) {
    const response = NextResponse.next();
    response.headers.set('x-request-id', requestId);
    response.headers.set('x-correlation-id', correlationId);
    return response;
  }

  const hasSession = Boolean(request.cookies.get(SESSION_COOKIE)?.value);

  if (pathname === '/login') {
    if (hasSession) {
      const url = new URL('/dashboard', origin);
      const response = NextResponse.redirect(url);
      response.headers.set('x-request-id', requestId);
      response.headers.set('x-correlation-id', correlationId);
      return response;
    }
    const response = NextResponse.next();
    response.headers.set('x-request-id', requestId);
    response.headers.set('x-correlation-id', correlationId);
    return response;
  }

  // All other pages require a session.
  if (!hasSession) {
    const url = new URL('/login', origin);
    const response = NextResponse.redirect(url);
    response.headers.set('x-request-id', requestId);
    response.headers.set('x-correlation-id', correlationId);
    return response;
  }

  const response = NextResponse.next();
  response.headers.set('x-request-id', requestId);
  response.headers.set('x-correlation-id', correlationId);
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
};
