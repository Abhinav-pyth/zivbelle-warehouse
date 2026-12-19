import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { APP_VERSION } from '@/lib/version';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' };

/** Liveness/readiness probe. Returns 200 when the app and database are reachable. */
export async function GET() {
  const startedAt = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json(
      {
        status: 'ok',
        database: 'ok',
        version: APP_VERSION,
        uptimeSeconds: Math.round(process.uptime()),
        responseTimeMs: Date.now() - startedAt,
        time: new Date().toISOString(),
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    logger.error('health check failed: database unreachable', { error, responseTimeMs: Date.now() - startedAt });
    return NextResponse.json(
      { status: 'error', database: 'unreachable', time: new Date().toISOString() },
      { status: 503, headers: NO_STORE },
    );
  }
}
