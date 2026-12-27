import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';

export async function GET(request: Request) {
  try {
    const user = await requireApiUser(request);
    const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { totpEnabled: true, totpVerifiedAt: true } });
    const recoveryCount = await prisma.recoveryCode.count({ where: { userId: user.id, usedAt: null } });
    return NextResponse.json({ enabled: dbUser.totpEnabled, verifiedAt: dbUser.totpVerifiedAt, recoveryCodesRemaining: recoveryCount });
  } catch (error) {
    return jsonError(error);
  }
}
