import { NextResponse } from 'next/server';
import { z } from 'zod';
import QRCode from 'qrcode';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { auditSafe } from '@/lib/audit';
import { generateTotpSecret, buildOtpauthUrl, encryptTotpSecret } from '@/lib/totp';

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request);
    const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (dbUser.totpEnabled) throw new ApiError(409, 'Two-factor authentication is already enabled.', 'ALREADY_ENABLED');

    const secret = generateTotpSecret();
    await prisma.user.update({ where: { id: user.id }, data: { totpSecret: encryptTotpSecret(secret), totpVerifiedAt: null } });

    const otpauthUrl = buildOtpauthUrl(secret, dbUser.email);
    const qrDataUrl = await QRCode.toDataURL(otpauthUrl);
    await auditSafe({ userId: user.id, action: 'TOTP_SETUP_STARTED', entityType: 'USER', entityId: user.id });
    return NextResponse.json({ secret, otpauthUrl, qrDataUrl });
  } catch (error) {
    return jsonError(error);
  }
}
