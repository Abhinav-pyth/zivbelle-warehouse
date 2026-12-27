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
];

export const EXPECTED_MIGRATIONS: string[] = [
  '20261215025124_init',
  '20261215100000_add_manufacturer',
  '20261215133616_add_accounts',
  '20261215140603_add_accounts_features',
  '20261216090000_accounts_ledger_banks_receipts',
  '20261216100000_order_money',
  '20261216110000_accounts_followups',
  '20261216110001_accounts_followups',
  '20261216120000_important_contacts',
  '20261216130000_company_documents',
  '20261217120000_add_manufacturer_bank',
  '20261217150000_add_expense_manufacturer',
  '20261217160000_add_file_asset',
  '20261218000000_compress_file_asset_data',
  '20261218010000_login_lockout_fields',
  '20261219000000_add_rate_limit_bucket',
  '20261220000000_add_inventory_location_transfer',
  '20261221000000_add_customers_followups',
  '20261221100000_add_sales_invoices',
  '20261221152449_dashboard_indexes',
  '20261221200000_db_perf_indexes',
  '20261222100000_scan_idempotency',
  '20261222135218_add_qr_codes',
  '20261222135500_add_qr_destination_url',
  '20261222140000_drop_qr_logo_url',
  '20261222150000_add_qr_code_scans',
  '20261222160000_simplify_qr_scans',
  '20261222170000_add_qr_sharing',
  '20261222180000_add_qr_scan_sources',
  '20261222190000_add_qr_approval',
  '20261222200000_add_qr_ab_variants',
  '20261222210000_add_qr_language',
  '20261225100000_add_two_factor_auth',
  '20261226000000_add_performance_indexes',
  '20261227000000_convert_sizes_to_eu',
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

  // 2. Migration readiness: _prisma_migrations must exist and contain all expected migrations.
  await run('migrations', async () => {
    const rows = await prisma.$queryRaw<{ migration_name: string }[]>`
      SELECT migration_name::text AS migration_name FROM "_prisma_migrations"
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
    const applied = new Set(rows.map((r) => r.migration_name));
    const missing = EXPECTED_MIGRATIONS.filter((m) => !applied.has(m));
    if (missing.length > 0) {
      throw new Error(`missing migrations: ${missing.length}`);
    }
    if (applied.size === 0) {
      throw new Error('no migrations applied');
    }
  });

  // 3. Critical tables and columns via PostgreSQL metadata.
  await run('schema', async () => {
    const requiredTables = [...new Set(REQUIRED_TABLES_AND_COLUMNS.map((r) => r.table))];
    const rows = await prisma.$queryRaw<{ table_name: string; column_name: string }[]>`
      SELECT table_name::text AS table_name, column_name::text AS column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = ANY(${requiredTables}::text[])`;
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
