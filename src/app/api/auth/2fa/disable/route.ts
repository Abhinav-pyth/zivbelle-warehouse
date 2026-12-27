import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser, verifyPassword } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { auditSafe } from '@/lib/audit';
import { verifyTotp, hashRecoveryCode } from '@/lib/totp';

const schema = z.object({
  password: z.string().min(1).max(200),
  code: z.string().trim().max(20).optional(),
  recoveryCode: z.string().trim().max(40).optional(),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request);
    const body = schema.parse(await readJson(request));
    const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!(await verifyPassword(body.password, dbUser.passwordHash))) {
      throw new ApiError(400, 'Current password is incorrect.', 'INVALID_PASSWORD');
    }
    if (!dbUser.totpEnabled) throw new ApiError(400, 'Two-factor authentication is not enabled.', 'NOT_ENABLED');

    let ok = false;
    if (body.code) {
      ok = !!dbUser.totpSecret && verifyTotp(dbUser.totpSecret, body.code);
    } else if (body.recoveryCode) {
      const hash = hashRecoveryCode(body.recoveryCode);
      const row = await prisma.recoveryCode.findFirst({ where: { userId: user.id, codeHash: hash, usedAt: null } });
      ok = !!row;
      if (ok && row) await prisma.recoveryCode.update({ where: { id: row.id }, data: { usedAt: new Date() } });
    }
    if (!ok) throw new ApiError(401, 'Invalid verification code.', 'INVALID_TOTP');

    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { totpEnabled: false, totpSecret: null, totpVerifiedAt: null } }),
      prisma.recoveryCode.deleteMany({ where: { userId: user.id } }),
      prisma.twoFactorChallenge.deleteMany({ where: { userId: user.id } }),
    ]);
    await auditSafe({ userId: user.id, action: 'TOTP_DISABLED', entityType: 'USER', entityId: user.id });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
