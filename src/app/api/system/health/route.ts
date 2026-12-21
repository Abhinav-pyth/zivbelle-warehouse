import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { runReadinessChecks } from '@/lib/health';
import { getMonitoringSnapshot } from '@/lib/monitoring';
import { APP_VERSION } from '@/lib/version';
import { recordMigrationStatus } from '@/lib/monitoring';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const { ok, checks } = await runReadinessChecks();
    recordMigrationStatus(ok && checks.migrations?.ok ? 'ready' : 'pending', { missing: checks.migrations?.error });
    const snapshot = getMonitoringSnapshot();
    return NextResponse.json({
      version: APP_VERSION,
      uptimeSeconds: Math.round(process.uptime()),
      time: new Date().toISOString(),
      health: { ok, checks },
      monitoring: snapshot,
    });
  } catch (error) {
    return jsonError(error);
  }
}
