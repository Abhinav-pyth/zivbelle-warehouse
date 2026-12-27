import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { auditSafe } from '@/lib/audit';
import { verifyTotp, generateRecoveryCodes, hashRecoveryCode } from '@/lib/totp';

const schema = z.object({ code: z.string().trim().min(1).max(20) });

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request);
    const body = schema.parse(await readJson(request));
    const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!dbUser.totpSecret) throw new ApiError(400, 'Start setup first.', 'SETUP_NOT_STARTED');
    if (dbUser.totpEnabled) throw new ApiError(409, 'Two-factor authentication is already enabled.', 'ALREADY_ENABLED');

    if (!verifyTotp(dbUser.totpSecret, body.code)) {
      throw new ApiError(401, 'The verification code is incorrect.', 'INVALID_TOTP');
    }

    const recoveryCodes = generateRecoveryCodes();
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { totpEnabled: true, totpVerifiedAt: new Date() } }),
      prisma.recoveryCode.deleteMany({ where: { userId: user.id } }),
      prisma.recoveryCode.createMany({ data: recoveryCodes.map((c) => ({ userId: user.id, codeHash: hashRecoveryCode(c) })) }),
    ]);
    await auditSafe({ userId: user.id, action: 'TOTP_ENABLED', entityType: 'USER', entityId: user.id });
    return NextResponse.json({ ok: true, recoveryCodes });
  } catch (error) {
    return jsonError(error);
  }
}
