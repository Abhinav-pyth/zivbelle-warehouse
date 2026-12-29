import type { Metadata } from 'next';
import { requirePageAdmin } from '@/lib/auth';
import { runReadinessChecks } from '@/lib/health';
import { getMonitoringSnapshot, getRecentDbErrorCount } from '@/lib/monitoring';
import { APP_VERSION } from '@/lib/version';
import { CURRENT_RELEASE } from '@/lib/changelog';
import { getSetupChecks } from '@/lib/setup-checks';
import { getBackupStatus, type BackupStatus } from '@/lib/backup';
import { reconcileStockLedger, type StockReconciliationResult } from '@/lib/stock-integrity';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/feedback';

export const metadata: Metadata = { title: 'System Health' };
export const dynamic = 'force-dynamic';

export default async function SystemHealthPage() {
  await requirePageAdmin();
  const { ok, checks } = await runReadinessChecks();
  const snapshot = getMonitoringSnapshot();
  const setupChecks = getSetupChecks();
  const recentDatabaseErrors = getRecentDbErrorCount(5);
  let backupStatus: BackupStatus | null = null;
  try {
    backupStatus = await getBackupStatus();
  } catch {
    backupStatus = null;
  }
  let reconciliation: StockReconciliationResult | null = null;
  try {
    reconciliation = await reconcileStockLedger();
  } catch {
    reconciliation = null;
  }

  const failedEvents = snapshot.events.filter((e) => e.level === 'error').slice(0, 10);
  const failedBackground = snapshot.events.filter((e) => /backup_job|barcode_job|marketplace_sync/.test(e.type) && e.level !== 'info').slice(0, 10);

  return (
    <div>
      <PageHeader
        title="System Health"
        description="Database readiness, background jobs, setup checks and recent errors."
        actions={<Badge variant={ok ? 'success' : 'danger'}>{ok ? 'All checks passed' : 'Needs attention'}</Badge>}
      />
      <div className="mb-5 grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Application</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm text-neutral-700">
            <p>Version: {APP_VERSION}</p>
            <p>Uptime: {Math.round(process.uptime())} seconds</p>
            <p>Overall: {ok ? 'OK' : 'ERROR'}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Release notes (v{APP_VERSION})</CardTitle>
            <CardDescription>{CURRENT_RELEASE ? CURRENT_RELEASE.title : 'No release notes available.'}</CardDescription>
          </CardHeader>
          <CardContent>
            {CURRENT_RELEASE ? (
              <ul className="list-disc space-y-1 pl-5 text-sm text-neutral-700">
                {CURRENT_RELEASE.changes.map((change, i) => (
                  <li key={i}>{change}</li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-neutral-500">No release notes available.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Database</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm text-neutral-700">
            <p>Connectivity: {checks.database?.ok ? 'OK' : 'ERROR'}</p>
            <p>Migrations: {checks.migrations?.ok ? 'Ready' : 'Pending or error'}</p>
            <p>Schema: {checks.schema?.ok ? 'OK' : 'ERROR'}</p>
            <p>Dependencies: {checks.dependencies?.ok ? 'OK' : 'ERROR'}</p>
            <p>Recent DB errors (5 min): {recentDatabaseErrors}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-row items-start justify-between gap-3">
            <div>
              <CardTitle>Backup status</CardTitle>
              <CardDescription>Latest backup file, age and durable storage.</CardDescription>
            </div>
            <Badge variant={backupStatus?.ok ? 'success' : 'warning'}>{backupStatus?.ok ? 'Protected' : 'Needs attention'}</Badge>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-neutral-700">
            {backupStatus ? (
              <>
                <p>Latest backup: {backupStatus.latestBackup ? <span className="font-mono text-xs">{backupStatus.latestBackup}</span> : 'None'}</p>
                <p>Age: {backupStatus.latestBackupAgeHours !== null ? `${backupStatus.latestBackupAgeHours} hours` : '—'} (limit {backupStatus.maxAgeHours} hours)</p>
                <p>Durable copy: {backupStatus.latestBackupDurable ? 'Yes' : 'No'}</p>
                <p>Backups: {backupStatus.totalBackups} total · {backupStatus.durableBackups} durable</p>
                <p>Storage: R2 {backupStatus.storage.r2 ? 'ready' : 'off'} · S3 {backupStatus.storage.s3 ? 'ready' : 'off'} · Google Drive {backupStatus.storage.googleDriveConnected ? 'connected' : 'not connected'}</p>
                {backupStatus.warnings.length ? (
                  <ul className="list-disc space-y-1 pl-5 text-xs text-amber-700">
                    {backupStatus.warnings.map((warning, i) => <li key={i}>{warning}</li>)}
                  </ul>
                ) : null}
              </>
            ) : <p className="text-sm text-red-600">Backup status could not be read.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-row items-start justify-between gap-3">
            <div>
              <CardTitle>Stock ledger reconciliation</CardTitle>
              <CardDescription>Compares each stock balance with the sum of its inventory movements. Read only.</CardDescription>
            </div>
            <Badge variant={reconciliation?.ok ? 'success' : 'danger'}>{reconciliation?.ok ? 'Balanced' : 'Mismatch'}</Badge>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-neutral-700">
            {reconciliation ? (
              <>
                <p>Balances checked: {reconciliation.checkedBalances} · Movements checked: {reconciliation.checkedMovements}</p>
                <p>Mismatches: {reconciliation.mismatches.length} · Negative or invalid balances: {reconciliation.negativeBalances.length}</p>
                {reconciliation.mismatches.length ? (
                  <ul className="max-h-40 space-y-1 overflow-auto text-xs text-red-700">
                    {reconciliation.mismatches.map((row) => (
                      <li key={row.variantId}>{row.sku ?? row.variantId}: balance {row.balanceOnHand}, ledger {row.ledgerOnHand} (difference {row.difference})</li>
                    ))}
                  </ul>
                ) : null}
              </>
            ) : <p className="text-sm text-red-600">Stock reconciliation could not run.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Latest backup job</CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="whitespace-pre-wrap text-xs text-neutral-700">{JSON.stringify(snapshot.lastBackup ?? 'None', null, 2)}</pre>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Latest marketplace sync</CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="whitespace-pre-wrap text-xs text-neutral-700">{JSON.stringify(snapshot.lastSync ?? 'None', null, 2)}</pre>
          </CardContent>
        </Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Failed background tasks</CardTitle>
            <CardDescription>Backup, barcode and marketplace jobs that failed or warned.</CardDescription>
          </CardHeader>
          <CardContent>
            {failedBackground.length === 0 ? <p className="text-sm text-neutral-500">None</p> : (
              <ul className="space-y-1 text-xs text-neutral-700">
                {failedBackground.map((e) => <li key={e.id}>{e.at} {e.type}: {e.message}</li>)}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Recent application errors</CardTitle>
          </CardHeader>
          <CardContent>
            {failedEvents.length === 0 ? <p className="text-sm text-neutral-500">None</p> : (
              <ul className="space-y-1 text-xs text-neutral-700">
                {failedEvents.map((e) => <li key={e.id}>{e.at} {e.type}: {e.message}</li>)}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>External setup checks</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1 text-xs text-neutral-700">
              {setupChecks.map((check) => (
                <li key={check.id}>
                  <Badge variant={check.configured ? 'success' : check.required ? 'danger' : 'muted'} className="mr-1.5 align-middle">
                    {check.configured ? 'OK' : check.required ? 'Missing' : 'Optional'}
                  </Badge>
                  {check.name}
                  {check.missing.length > 0 ? ` (${check.missing.join(', ')})` : ''}
                  {check.message ? ` - ${check.message}` : ''}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Recent monitoring events</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="max-h-64 space-y-1 overflow-auto text-xs text-neutral-700">
              {snapshot.events.slice(0, 20).map((e) => <li key={e.id}>{e.at} [{e.level}] {e.type}: {e.message}</li>)}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
