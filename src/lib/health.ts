import { prisma } from './db';
import { logger } from './logger';
import { APP_VERSION } from './version';

export const REQUIRED_TABLES_AND_COLUMNS: Array<{ table: string; column: string }> = [
  { table: 'User', column: 'id' },
  { table: 'User', column: 'failedLoginAttempts' },
  { table: 'User', column: 'lockedUntil' },
  { table: 'User', column: 'totpSecret' },
  { table: 'User', column: 'totpEnabled' },
  { table: 'RecoveryCode', column: 'id' },
  { table: 'TwoFactorChallenge', column: 'id' },
  { table: 'Customer', column: 'id' },
  { table: 'Customer', column: 'notes' },
  { table: 'CustomerFollowUp', column: 'id' },
  { table: 'RateLimitBucket', column: 'key' },
  { table: 'Invoice', column: 'id' },
  { table: 'Order', column: 'id' },
  { table: 'Product', column: 'id' },
  { table: 'ProductVariant', column: 'id' },
  { table: 'InventoryBalance', column: 'id' },
  { table: 'Session', column: 'id' },
  { table: 'Role', column: 'id' },
  { table: 'Setting', column: 'key' },
  { table: 'QrCode', column: 'id' },
  { table: 'CompanyDocument', column: 'storage' },
  { table: 'CompanyDocument', column: 'r2Key' },
];

export const EXPECTED_MIGRATIONS: string[] = [
  '0001_init.sql',
  '0002_company_documents_r2.sql',
];

export interface CheckResult {
  name: string;
  ok: boolean;
  durationMs: number;
  error?: string;
}

export interface HealthReport {
  status: 'ok' | 'error';
  version: string;
  uptimeSeconds: number;
  responseTimeMs: number;
  time: string;
  checks: Record<string, 'ok' | 'error'>;
  liveness: 'ok';
}

export function livenessPayload(startedAt: number) {
  return {
    status: 'ok' as const,
    liveness: 'ok' as const,
    version: APP_VERSION,
    uptimeSeconds: Math.round(process.uptime()),
    responseTimeMs: Date.now() - startedAt,
    time: new Date().toISOString(),
  };
}

export async function runReadinessChecks(): Promise<{ ok: boolean; checks: Record<string, CheckResult> }> {
  const checks: Record<string, CheckResult> = {};
  const run = async (name: string, fn: () => Promise<void>) => {
    const start = Date.now();
    try {
      await fn();
      checks[name] = { name, ok: true, durationMs: Date.now() - start };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      checks[name] = { name, ok: false, durationMs: Date.now() - start, error: message };
      logger.error('health check failed', { check: name, error, durationMs: Date.now() - start });
    }
  };

  // 1. Database connectivity.
  await run('database', async () => {
    await prisma.$queryRaw`SELECT 1`;
  });

  // 2. Migration readiness: d1_migrations must contain all expected D1 migrations.
  await run('migrations', async () => {
    const rows = await prisma.$queryRaw<{ migration_name: string }[]>`
      SELECT name AS migration_name FROM "d1_migrations"`;
    const applied = new Set(rows.map((r) => r.migration_name));
    const missing = EXPECTED_MIGRATIONS.filter((m) => !applied.has(m));
    if (missing.length > 0) {
      throw new Error(`missing migrations: ${missing.length}`);
    }
    if (applied.size === 0) {
      throw new Error('no migrations applied');
    }
  });

  // 3. Critical tables and columns via SQLite metadata.
  await run('schema', async () => {
    const rows = await prisma.$queryRaw<{ table_name: string; column_name: string }[]>`
      SELECT m.name AS table_name, p.name AS column_name
      FROM sqlite_master m
      JOIN pragma_table_info(m.name) p
      WHERE m.type = 'table'
        AND m.name NOT GLOB '_cf_*'
        AND m.name NOT GLOB 'sqlite_*'`;
    const present = new Set(rows.map((r) => `${r.table_name}.${r.column_name}`));
    const missing = REQUIRED_TABLES_AND_COLUMNS.filter((r) => !present.has(`${r.table}.${r.column}`));
    if (missing.length > 0) {
      throw new Error(`missing schema objects: ${missing.length}`);
    }
  });

  // 4. Application dependency health (core reference data readable).
  await run('dependencies', async () => {
    await prisma.$queryRaw`SELECT 1 FROM "Role" LIMIT 1`;
    await prisma.$queryRaw`SELECT 1 FROM "Setting" LIMIT 1`;
  });

  const ok = Object.values(checks).every((c) => c.ok);
  return { ok, checks };
}
