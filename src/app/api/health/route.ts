import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

/** Liveness/readiness probe. Returns 200 when the app and database are reachable. */
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: 'ok', database: 'ok' });
  } catch (error) {
    console.error('[health] database check failed', error);
    return NextResponse.json({ status: 'error', database: 'unreachable' }, { status: 503 });
  }
}
