import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { verifyPassword, createSession, sessionCookieOptions, SESSION_COOKIE } from '@/lib/auth';
import { ApiError, clientIp, jsonError, readJson } from '@/lib/http';
import { rateLimit } from '@/lib/rate-limit';
import { auditSafe } from '@/lib/audit';
import { logger } from '@/lib/logger';

const schema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(1).max(200),
});

export async function POST(request: Request) {
  try {
    const ip = clientIp(request);
    const body = schema.parse(await readJson(request));
    rateLimit(`login:${ip}:${body.email.toLowerCase()}`, 10, 5 * 60 * 1000);
    const user = await prisma.user.findUnique({ where: { email: body.email.toLowerCase() }, include: { role: true } });
    const valid = user ? await verifyPassword(body.password, user.passwordHash) : false;
    if (!user || !valid) {
      await auditSafe({ action: 'LOGIN_FAILED', entityType: 'AUTH', details: { email: body.email.toLowerCase() }, ipAddress: ip });
      throw new ApiError(401, 'Email or password is incorrect.', 'INVALID_CREDENTIALS');
    }
    if (!user.isActive || user.deletedAt) throw new ApiError(403, 'This account is inactive. Contact an administrator.', 'ACCOUNT_INACTIVE');
    const session = await createSession(user.id, { ip, userAgent: request.headers.get('user-agent') ?? undefined });
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await auditSafe({ userId: user.id, action: 'LOGIN', entityType: 'USER', entityId: user.id, ipAddress: ip });
    logger.info('user signed in', { userId: user.id });
    const response = NextResponse.json({
      user: { id: user.id, name: user.name, email: user.email, role: user.role.code, roleName: user.role.name },
    });
    response.cookies.set(SESSION_COOKIE, session.token, sessionCookieOptions(session.expiresAt));
    return response;
  } catch (error) {
    return jsonError(error);
  }
}
