import { PrismaClient } from '@prisma/client';
import { createBackup, readBackupFile, restoreBackup, verifyBackupChecksum } from './backup';

export interface DrillDatabaseUrls {
  sourceUrl: string;
  targetUrl: string;
}

export function databaseName(url: string): string {
  try {
    const raw = new URL(url).pathname.replace(/^\/+/, '').split('?')[0] || '';
    // SQLite file URLs end with a file name such as "target_drill.db".
    // Strip the extension so the safety check can match the database stem.
    return raw.replace(/\.[^.]+$/, '');
  } catch {
    return '';
  }
}

export function isSafeDrillTarget(sourceUrl: string, targetUrl: string): boolean {
  const sourceName = databaseName(sourceUrl);
  const targetName = databaseName(targetUrl);
  if (!targetName) return false;
  if (sourceUrl === targetUrl || sourceName === targetName) return false;
  return targetName.endsWith('_drill') || targetName.endsWith('_test');
}

export interface RestoreDrillResult {
  ok: boolean;
  sourceDatabase: string;
  targetDatabase: string;
  backupFileName: string | null;
  backupCreatedAt: string | null;
  checksum: string | null;
  restoredRows: number;
  verifiedTables: number;
  message: string;
}

export async function runRestoreDrill(urls: DrillDatabaseUrls): Promise<RestoreDrillResult> {
  if (!isSafeDrillTarget(urls.sourceUrl, urls.targetUrl)) {
    throw new Error('The drill target must be a separate database whose name ends with _drill or _test.');
  }

  const source = new PrismaClient({ datasources: { db: { url: urls.sourceUrl } } });
  const target = new PrismaClient({ datasources: { db: { url: urls.targetUrl } } });

  try {
    const backup = await createBackup(source);
    const content = await readBackupFile(backup.fileName);
    if (!verifyBackupChecksum(content)) {
      throw new Error('The backup checksum failed before restore.');
    }

    const { execSync } = await import('node:child_process');
    const isSqlite = urls.targetUrl.startsWith('file:') || urls.targetUrl.startsWith('sqlite:');
    const migrateCmd = isSqlite
      ? 'npx prisma db push --skip-generate --accept-data-loss'
      : 'npx prisma migrate deploy';
    execSync(migrateCmd, {
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: urls.targetUrl, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
    });

    const restored = await restoreBackup(content, target);

    const BACKUP_MODELS = (await import('./backup')).BACKUP_MODELS;
    let verifiedTables = 0;
    for (const model of BACKUP_MODELS) {
      const tableName = model.charAt(0).toUpperCase() + model.slice(1);
      const rows = await target.$queryRawUnsafe<Array<{ count: bigint }>>(
        `SELECT COUNT(*) AS count FROM "${tableName}"`,
      );
      const actual = Number(rows[0]?.count ?? 0);
      const expected = backup.manifest.models[model] ?? 0;
      if (actual !== expected) {
        throw new Error(`Table ${tableName} has ${actual} rows but the backup has ${expected}.`);
      }
      verifiedTables += 1;
    }

    return {
      ok: true,
      sourceDatabase: databaseName(urls.sourceUrl),
      targetDatabase: databaseName(urls.targetUrl),
      backupFileName: backup.fileName,
      backupCreatedAt: backup.createdAt,
      checksum: backup.checksum,
      restoredRows: restored.rows,
      verifiedTables,
      message: 'Restore drill completed and all table counts match.',
    };
  } finally {
    await source.$disconnect();
    await target.$disconnect();
  }
}