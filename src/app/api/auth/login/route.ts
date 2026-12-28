import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { createHash, randomBytes } from 'node:crypto';
import { verifyPassword, createSession, sessionCookieOptions, SESSION_COOKIE } from '@/lib/auth';
import { ApiError, clientIp, jsonError, readJson } from '@/lib/http';
import { rateLimit } from '@/lib/rate-limit';
import { auditSafe } from '@/lib/audit';
import { logger } from '@/lib/logger';
import { isLocked, lockMessage, nextLockState } from '@/lib/login-guard';

const schema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(1).max(200),
  turnstileToken: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const ip = clientIp(request);
    const body = schema.parse(await readJson(request));
    await rateLimit(`login-ip:${ip}`, 30, 5 * 60 * 1000);
    await rateLimit(`login:${ip}:${body.email.toLowerCase()}`, 10, 5 * 60 * 1000);
    const turnstileSecret = (process.env.TURNSTILE_SECRET_KEY ?? '').trim();
    if (turnstileSecret) {
      if (!body.turnstileToken) throw new ApiError(400, 'Please complete the verification and try again.', 'TURNSTILE_MISSING');
      const params = new URLSearchParams();
      params.set('secret', turnstileSecret);
      params.set('response', body.turnstileToken);
      params.set('remoteip', ip);
      const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: params });
      const verifyData = (await verifyRes.json().catch(() => ({}))) as { success?: boolean };
      if (!verifyData.success) throw new ApiError(400, 'Verification failed. Please try again.', 'TURNSTILE_FAILED');
    }
    const user = await prisma.user.findUnique({ where: { email: body.email.toLowerCase() }, include: { role: true } });
    if (user && isLocked(user.lockedUntil)) {
      await auditSafe({ action: 'LOGIN_LOCKED', entityType: 'AUTH', details: { email: body.email.toLowerCase() }, ipAddress: ip });
      throw new ApiError(429, lockMessage(user.lockedUntil!), 'ACCOUNT_LOCKED');
    }
    const valid = user ? await verifyPassword(body.password, user.passwordHash) : false;
    if (!user || !valid) {
      if (user) {
        const next = nextLockState(user.failedLoginAttempts);
        await prisma.user.update({ where: { id: user.id }, data: next });
        if (next.lockedUntil) {
          await auditSafe({ userId: user.id, action: 'ACCOUNT_LOCKED', entityType: 'USER', entityId: user.id, details: { minutes: 15 }, ipAddress: ip });
        }
      }
      await auditSafe({ action: 'LOGIN_FAILED', entityType: 'AUTH', details: { email: body.email.toLowerCase() }, ipAddress: ip });
      throw new ApiError(401, 'Email or password is incorrect.', 'INVALID_CREDENTIALS');
    }
    if (!user.isActive || user.deletedAt) throw new ApiError(403, 'This account is inactive. Contact an administrator.', 'ACCOUNT_INACTIVE');
    await prisma.user.update({ where: { id: user.id }, data: { failedLoginAttempts: 0, lockedUntil: null } });

    if (user.totpEnabled) {
      const token = randomBytes(32).toString('hex');
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
      await prisma.twoFactorChallenge.create({ data: { userId: user.id, tokenHash, expiresAt } });
      await auditSafe({ userId: user.id, action: 'LOGIN_2FA_CHALLENGE', entityType: 'USER', entityId: user.id, ipAddress: ip });
      return NextResponse.json({ requiresTwoFactor: true, challengeToken: token });
    }

    await prisma.session.deleteMany({ where: { userId: user.id, expiresAt: { lte: new Date() } } });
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
