import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { SESSION_COOKIE, deleteSessionByToken } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { auditSafe } from '@/lib/audit';
import { prisma } from '@/lib/db';

export async function POST() {
  try {
    const store = await cookies();
    const token = store.get(SESSION_COOKIE)?.value;
    if (token) {
      const session = await prisma.session.findUnique({ where: { id: (await import('node:crypto')).createHash('sha256').update(token).digest('hex') } });
      await deleteSessionByToken(token);
      if (session) await auditSafe({ userId: session.userId, action: 'LOGOUT', entityType: 'USER', entityId: session.userId });
    }
    const response = NextResponse.json({ ok: true });
    response.cookies.set(SESSION_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0, secure: (process.env.APP_URL ?? '').startsWith('https://') });
    return response;
  } catch (error) {
    return jsonError(error);
  }
}
