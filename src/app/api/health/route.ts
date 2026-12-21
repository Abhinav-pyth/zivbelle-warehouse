import { NextResponse } from 'next/server';
import { runReadinessChecks } from '@/lib/health';
import { APP_VERSION } from '@/lib/version';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' };

/** Readiness probe: database, migrations, schema, and dependencies. */
export async function GET() {
  const startedAt = Date.now();
  const { ok, checks } = await runReadinessChecks();
  const checkStatus = (name: string) => (checks[name]?.ok ? 'ok' : 'error');
  const databaseOk = checks.database?.ok ?? false;

  const body = {
    status: ok ? 'ok' : 'error',
    database: databaseOk ? 'ok' : 'unreachable',
    version: APP_VERSION,
    uptimeSeconds: Math.round(process.uptime()),
    responseTimeMs: Date.now() - startedAt,
    time: new Date().toISOString(),
    checks: {
      database: checkStatus('database'),
      migrations: checkStatus('migrations'),
      schema: checkStatus('schema'),
      dependencies: checkStatus('dependencies'),
    },
  };

  return NextResponse.json(body, { status: ok ? 200 : 503, headers: NO_STORE });
}
