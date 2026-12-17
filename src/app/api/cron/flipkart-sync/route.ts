import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { ApiError, jsonError } from '@/lib/http';
import { syncFlipkartOrders } from '@/lib/flipkart';
import type { SessionUser } from '@/lib/auth';

export const maxDuration = 120;

async function run(request: Request) {
  try {
    const secret = process.env.CRON_SECRET?.trim();
    const authorization = request.headers.get('authorization')?.trim() ?? '';
    if (!secret || authorization !== `Bearer ${secret}`) {
      throw new ApiError(401, 'A valid cron secret is required.', 'UNAUTHORIZED');
    }

    const user = await prisma.user.findFirst({
      where: { isActive: true, deletedAt: null, role: { code: 'ADMIN' } },
      include: { role: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!user) throw new ApiError(503, 'No active administrator is available for scheduled Flipkart sync.', 'NO_ADMIN_USER');

    const sessionUser: SessionUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role.code,
      roleName: user.role.name,
    };

    const url = new URL(request.url);
    const daysRaw = url.searchParams.get('days');
    const days = daysRaw ? Number(daysRaw) : undefined;
    if (days !== undefined && (!Number.isInteger(days) || days < 1 || days > 30)) {
      throw new ApiError(422, 'days must be a whole number between 1 and 30.', 'INVALID_DAYS');
    }

    const result = await syncFlipkartOrders(sessionUser, { days });
    return NextResponse.json(result);
  } catch (error) {
    return jsonError(error);
  }
}

export async function GET(request: Request) {
  return run(request);
}

export async function POST(request: Request) {
  return run(request);
}
