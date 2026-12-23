import { NextResponse } from 'next/server';
import { runReadinessChecks } from '@/lib/health';
import { getRecentDbErrorCount } from '@/lib/monitoring';
import { APP_VERSION } from '@/lib/version';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' };

/** Readiness probe: database, migrations, schema, and dependencies. */
export async function GET() {
  const startedAt = Date.now();
  const { ok, checks } = await runReadinessChecks();
  const checkStatus = (name: string) => (checks[name]?.ok ? 'ok' : 'error');
  const databaseOk = checks.database?.ok ?? false;
  const recentDatabaseErrors = getRecentDbErrorCount(5);

  const body = {
    status: ok ? 'ok' : 'error',
    database: databaseOk ? 'ok' : 'unreachable',
    degraded: recentDatabaseErrors > 0,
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
    recentDatabaseErrors,
  };

  return NextResponse.json(body, { status: ok ? 200 : 503, headers: NO_STORE });
}
