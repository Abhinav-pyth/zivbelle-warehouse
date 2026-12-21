import { requirePageAdmin } from '@/lib/auth';
import { runReadinessChecks } from '@/lib/health';
import { getMonitoringSnapshot } from '@/lib/monitoring';
import { APP_VERSION } from '@/lib/version';
import { getSetupChecks } from '@/lib/setup-checks';

export const dynamic = 'force-dynamic';

export default async function SystemHealthPage() {
  await requirePageAdmin();
  const { ok, checks } = await runReadinessChecks();
  const snapshot = getMonitoringSnapshot();
  const setupChecks = getSetupChecks();

  const failedEvents = snapshot.events.filter((e) => e.level === 'error').slice(0, 10);
  const failedBackground = snapshot.events.filter((e) => /backup_job|barcode_job|marketplace_sync/.test(e.type) && e.level !== 'info').slice(0, 10);

  return (
    <div className="space-y-6 p-6">
      <h1 className="text-2xl font-semibold">System health</h1>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded border p-4">
          <h2 className="font-medium">Application</h2>
          <p>Version: {APP_VERSION}</p>
          <p>Uptime: {Math.round(process.uptime())} seconds</p>
          <p>Overall: {ok ? 'OK' : 'ERROR'}</p>
        </section>
        <section className="rounded border p-4">
          <h2 className="font-medium">Database</h2>
          <p>Connectivity: {checks.database?.ok ? 'OK' : 'ERROR'}</p>
          <p>Migrations: {checks.migrations?.ok ? 'Ready' : 'Pending or error'}</p>
          <p>Schema: {checks.schema?.ok ? 'OK' : 'ERROR'}</p>
          <p>Dependencies: {checks.dependencies?.ok ? 'OK' : 'ERROR'}</p>
        </section>
        <section className="rounded border p-4">
          <h2 className="font-medium">Latest backup job</h2>
          <pre className="text-xs whitespace-pre-wrap">{JSON.stringify(snapshot.lastBackup ?? 'None', null, 2)}</pre>
        </section>
        <section className="rounded border p-4">
          <h2 className="font-medium">Latest marketplace sync</h2>
          <pre className="text-xs whitespace-pre-wrap">{JSON.stringify(snapshot.lastSync ?? 'None', null, 2)}</pre>
        </section>
      </div>
      <section className="rounded border p-4">
        <h2 className="font-medium">Failed background tasks</h2>
        {failedBackground.length === 0 ? <p>None</p> : (
          <ul className="text-xs space-y-1">
            {failedBackground.map((e) => <li key={e.id}>{e.at} {e.type}: {e.message}</li>)}
          </ul>
        )}
      </section>
      <section className="rounded border p-4">
        <h2 className="font-medium">Recent application errors</h2>
        {failedEvents.length === 0 ? <p>None</p> : (
          <ul className="text-xs space-y-1">
            {failedEvents.map((e) => <li key={e.id}>{e.at} {e.type}: {e.message}</li>)}
          </ul>
        )}
      </section>
      <section className="rounded border p-4">
        <h2 className="font-medium">External setup checks</h2>
        <ul className="text-xs space-y-1">
          {setupChecks.map((check) => (
            <li key={check.id}>
              {check.configured ? 'OK' : check.required ? 'MISSING' : 'OPTIONAL'}: {check.name}
              {check.missing.length > 0 ? ` (${check.missing.join(', ')})` : ''}
              {check.message ? ` - ${check.message}` : ''}
            </li>
          ))}
        </ul>
      </section>
      <section className="rounded border p-4">
        <h2 className="font-medium">Recent monitoring events</h2>
        <ul className="text-xs space-y-1 max-h-64 overflow-auto">
          {snapshot.events.slice(0, 20).map((e) => <li key={e.id}>{e.at} [{e.level}] {e.type}: {e.message}</li>)}
        </ul>
      </section>
    </div>
  );
}
