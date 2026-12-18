import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser, verifyPassword, hashPassword, createSession, sessionCookieOptions, SESSION_COOKIE } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { auditSafe } from '@/lib/audit';

const schema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters.')
    .max(200)
    .regex(/[A-Za-z]/, 'New password must contain a letter.')
    .regex(/\d/, 'New password must contain a number.'),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request);
    const body = schema.parse(await readJson(request));
    const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!(await verifyPassword(body.currentPassword, dbUser.passwordHash))) {
      throw new ApiError(400, 'Current password is incorrect.', 'INVALID_PASSWORD');
    }
    const passwordHash = await hashPassword(body.newPassword);
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null } }),
      prisma.session.deleteMany({ where: { userId: user.id } }),
    ]);
    const session = await createSession(user.id);
    await auditSafe({ userId: user.id, action: 'PASSWORD_CHANGED', entityType: 'USER', entityId: user.id });
    const response = NextResponse.json({ ok: true });
    response.cookies.set(SESSION_COOKIE, session.token, sessionCookieOptions(session.expiresAt));
    return response;
  } catch (error) {
    return jsonError(error);
  }
}
