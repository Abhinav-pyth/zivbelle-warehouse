import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { prisma } from '@/lib/db';
import { verifyPassword } from '@/lib/auth';
import { createSession, sessionCookieOptions, SESSION_COOKIE } from '@/lib/auth';
import { ApiError, clientIp, jsonError, readJson } from '@/lib/http';
import { rateLimit } from '@/lib/rate-limit';
import { auditSafe } from '@/lib/audit';
import { logger } from '@/lib/logger';
import { verifyTotp } from '@/lib/totp';
import { hashRecoveryCode } from '@/lib/totp';

const schema = z.object({
  challengeToken: z.string().min(1).max(200),
  code: z.string().trim().max(20).optional(),
  recoveryCode: z.string().trim().max(40).optional(),
});

export async function POST(request: Request) {
  try {
    const ip = clientIp(request);
    await rateLimit(`2fa-verify-ip:${ip}`, 20, 5 * 60 * 1000);
    const body = schema.parse(await readJson(request));
    if (!body.code && !body.recoveryCode) throw new ApiError(400, 'Enter a verification code.', 'MISSING_CODE');

    const tokenHash = createHash('sha256').update(body.challengeToken).digest('hex');
    const challenge = await prisma.twoFactorChallenge.findUnique({ where: { tokenHash }, include: { user: { include: { role: true } } } });
    if (!challenge || challenge.expiresAt <= new Date()) {
      if (challenge) await prisma.twoFactorChallenge.delete({ where: { id: challenge.id } }).catch(() => undefined);
      throw new ApiError(401, 'This sign-in challenge has expired. Sign in again.', 'CHALLENGE_EXPIRED');
    }
    const user = challenge.user;
    if (!user.isActive || user.deletedAt) throw new ApiError(403, 'This account is inactive. Contact an administrator.', 'ACCOUNT_INACTIVE');

    let ok = false;
    let usedRecoveryId: string | null = null;
    if (body.recoveryCode) {
      const hash = hashRecoveryCode(body.recoveryCode);
      const row = await prisma.recoveryCode.findFirst({ where: { userId: user.id, codeHash: hash, usedAt: null } });
      if (row) { ok = true; usedRecoveryId = row.id; }
    } else if (body.code) {
      ok = !!user.totpSecret && verifyTotp(user.totpSecret, body.code);
    }
    if (!ok) {
      await auditSafe({ userId: user.id, action: 'LOGIN_2FA_FAILED', entityType: 'USER', entityId: user.id, ipAddress: ip });
      throw new ApiError(401, 'The verification code is incorrect.', 'INVALID_TOTP');
    }

    await prisma.twoFactorChallenge.delete({ where: { id: challenge.id } });
    if (usedRecoveryId) await prisma.recoveryCode.update({ where: { id: usedRecoveryId }, data: { usedAt: new Date() } });

    await prisma.session.deleteMany({ where: { userId: user.id, expiresAt: { lte: new Date() } } });
    const session = await createSession(user.id, { ip, userAgent: request.headers.get('user-agent') ?? undefined });
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date(), failedLoginAttempts: 0, lockedUntil: null } });
    await auditSafe({ userId: user.id, action: 'LOGIN', entityType: 'USER', entityId: user.id, ipAddress: ip });
    logger.info('user signed in (2fa)', { userId: user.id });

    const response = NextResponse.json({
      user: { id: user.id, name: user.name, email: user.email, role: user.role.code, roleName: user.role.name },
    });
    response.cookies.set(SESSION_COOKIE, session.token, sessionCookieOptions(session.expiresAt));
    return response;
  } catch (error) {
    return jsonError(error);
  }
}
