import { NextResponse } from 'next/server';
import { livenessPayload } from '@/lib/health';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' };

/** Liveness probe: the process is running. Does not touch the database. */
export async function GET() {
  const startedAt = Date.now();
  return NextResponse.json(livenessPayload(startedAt), { status: 200, headers: NO_STORE });
}
