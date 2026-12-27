import { prisma } from './db';
import { flipkartConfigured } from './flipkart';
import { s3Configured } from './s3-storage';
import { googleDriveConfigured, getGoogleDriveStatus } from './google-drive';

export type SetupCheckArea = 'backups' | 'marketplace' | 'cron' | 'restore' | 'core';

export type SetupCheckStatus = 'ready' | 'missing' | 'optional' | 'unavailable';

export interface SetupCheck {
  id: string;
  area: SetupCheckArea;
  name: string;
  required: boolean;
  configured: boolean;
  missing: string[];
  status: SetupCheckStatus;
  message?: string;
}

export interface SetupCheckSummary {
  checks: SetupCheck[];
  requiredMissing: string[];
  optionalConfigured: number;
  optionalTotal: number;
}

function envSet(name: string): boolean {
  return Boolean(process.env[name]?.trim());
}

function missingOf(names: string[]): string[] {
  return names.filter((name) => !envSet(name));
}

function makeCheck(input: {
  id: string;
  area: SetupCheckArea;
  name: string;
  required: boolean;
  env?: string[];
  configured?: boolean;
  missing?: string[];
  message?: string;
}): SetupCheck {
  const env = input.env ?? [];
  const missing = input.missing ?? missingOf(env);
  const configured = input.configured ?? missing.length === 0;
  const status: SetupCheckStatus = configured
    ? 'ready'
    : input.required
      ? 'missing'
      : 'optional';
  return {
    id: input.id,
    area: input.area,
    name: input.name,
    required: input.required,
    configured,
    missing,
    status,
    message: input.message,
  };
}

function commandAvailable(command: string): boolean {
  try {
    // child_process is optional: it exists on Node servers but not on Cloudflare Workers.
    const proc = process as unknown as { getBuiltinModule?: (id: string) => unknown };
    const mod = proc.getBuiltinModule?.('child_process') as typeof import('child_process') | undefined;
    if (!mod) return false;
    mod.execFileSync(command, ['--version'], { stdio: 'ignore', timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

/** Synchronous, environment-only setup checks. Never returns secret values. */
export function getSetupChecks(): SetupCheck[] {
  const pgToolsOk =
    commandAvailable('pg_dump') &&
    commandAvailable('pg_restore') &&
    commandAvailable('psql');

  return [
    makeCheck({
      id: 'database-url',
      area: 'core',
      name: 'PostgreSQL database connection',
      required: true,
      env: ['DATABASE_URL'],
    }),
    makeCheck({
      id: 'app-url',
      area: 'core',
      name: 'Public application URL',
      required: true,
      env: ['APP_URL'],
    }),
    makeCheck({
      id: 'cron-secret',
      area: 'cron',
      name: 'Cron job secret (CRON_SECRET)',
      required: true,
      env: ['CRON_SECRET'],
      message: 'Required by /api/cron/backup and /api/cron/flipkart-sync.',
    }),
    makeCheck({
      id: 'postgres-client-tools',
      area: 'backups',
      name: 'PostgreSQL client tools (pg_dump, pg_restore, psql)',
      required: false,
      configured: pgToolsOk,
      missing: pgToolsOk ? [] : ['pg_dump', 'pg_restore', 'psql'],
      message: 'Needed for the command-line backup and restore scripts.',
    }),
    makeCheck({
      id: 'google-drive',
      area: 'backups',
      name: 'Google Drive backup upload',
      required: false,
      env: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
      configured: googleDriveConfigured(),
      message: 'Optional remote storage for JSON backups.',
    }),
    makeCheck({
      id: 's3',
      area: 'backups',
      name: 'S3-compatible backup upload',
      required: false,
      env: ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY', 'S3_SECRET_KEY'],
      configured: s3Configured(),
      message: 'Optional remote storage for JSON backups.',
    }),
    makeCheck({
      id: 'production-restore-secret',
      area: 'restore',
      name: 'Production restore authorization secret',
      required: false,
      env: ['PRODUCTION_RESTORE_SECRET'],
      message: 'Only needed when restoring into a production database.',
    }),
    makeCheck({
      id: 'flipkart',
      area: 'marketplace',
      name: 'Flipkart live order sync',
      required: false,
      env: ['FLIPKART_APP_ID', 'FLIPKART_APP_SECRET'],
      configured: flipkartConfigured(),
      message: 'CSV import and manual entry work without these credentials.',
    }),
    makeCheck({
      id: 'website-webhook',
      area: 'marketplace',
      name: 'Website order webhook secret',
      required: false,
      env: ['WEBSITE_WEBHOOK_SECRET'],
      message: 'Only needed for the signed website order webhook.',
    }),
    makeCheck({
      id: 'shiprocket',
      area: 'marketplace',
      name: 'Shiprocket courier adapter',
      required: false,
      configured: false,
      missing: [],
      message: 'No adapter is registered. Upload courier label PDFs or implement the adapter contract.',
    }),
  ];
}

export function summarizeSetupChecks(checks: SetupCheck[] = getSetupChecks()): SetupCheckSummary {
  const requiredMissing = checks
    .filter((check) => check.required && !check.configured)
    .flatMap((check) => check.missing.length ? check.missing : [check.id]);
  const optional = checks.filter((check) => !check.required);
  return {
    checks,
    requiredMissing,
    optionalConfigured: optional.filter((check) => check.configured).length,
    optionalTotal: optional.length,
  };
}

/** Async status that also checks live connections and database state. */
export async function getSetupStatus() {
  const checks = getSetupChecks();
  const summary = summarizeSetupChecks(checks);

  let googleDriveConnected = false;
  let googleDriveMissing: string[] = [];
  try {
    const status = await getGoogleDriveStatus();
    googleDriveConnected = status.connected;
    googleDriveMissing = status.missing;
  } catch {
    googleDriveMissing = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'];
  }

  let activeAdminPresent = false;
  try {
    const admin = await prisma.user.findFirst({
      where: { isActive: true, deletedAt: null, role: { code: 'ADMIN' } },
      select: { id: true },
    });
    activeAdminPresent = Boolean(admin);
  } catch {
    activeAdminPresent = false;
  }

  return {
    ...summary,
    googleDriveConnected,
    googleDriveMissing,
    activeAdminPresent,
    generatedAt: new Date().toISOString(),
  };
}

// Aliases for different naming conventions.
export const getExternalSetupChecks = getSetupChecks;
export const runSetupChecks = getSetupChecks;
export const checkExternalSetup = getSetupChecks;
export const getExternalSetupStatus = getSetupStatus;
export const runSetupChecksAsync = getSetupStatus;