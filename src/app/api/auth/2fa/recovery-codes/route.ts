import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser, verifyPassword } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { auditSafe } from '@/lib/audit';
import { generateRecoveryCodes, hashRecoveryCode } from '@/lib/totp';

const schema = z.object({ password: z.string().min(1).max(200) });

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request);
    const body = schema.parse(await readJson(request));
    const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!dbUser.totpEnabled) throw new ApiError(400, 'Two-factor authentication is not enabled.', 'NOT_ENABLED');
    if (!(await verifyPassword(body.password, dbUser.passwordHash))) {
      throw new ApiError(400, 'Current password is incorrect.', 'INVALID_PASSWORD');
    }
    const recoveryCodes = generateRecoveryCodes();
    await prisma.$transaction([
      prisma.recoveryCode.deleteMany({ where: { userId: user.id } }),
      prisma.recoveryCode.createMany({ data: recoveryCodes.map((c) => ({ userId: user.id, codeHash: hashRecoveryCode(c) })) }),
    ]);
    await auditSafe({ userId: user.id, action: 'TOTP_RECOVERY_CODES_REGENERATED', entityType: 'USER', entityId: user.id });
    return NextResponse.json({ recoveryCodes });
  } catch (error) {
    return jsonError(error);
  }
}
