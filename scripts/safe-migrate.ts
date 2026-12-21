import 'dotenv/config';
import { spawnSync } from 'child_process';
import { readdir, stat, readFile } from 'fs/promises';
import path from 'path';
import { prisma } from '../src/lib/db';
import { isDestructiveSql, isResetRequested, pendingMigrationNames, isBackupFresh } from '../src/lib/migration-safety';

const ROOT = process.cwd();
const LOCK_KEY = 918273645; // arbitrary constant advisory lock key

async function pendingMigrations(): Promise<string[]> {
  const folders = (await readdir(path.join(ROOT, 'prisma', 'migrations'), { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  let applied: string[] = [];
  try {
    const rows = await prisma.$queryRaw<{ migration_name: string }[]>`
      SELECT migration_name FROM "_prisma_migrations"
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
    applied = rows.map((r) => r.migration_name);
  } catch {
    // First deploy: the migrations table does not exist yet.
  }
  return pendingMigrationNames(folders, applied);
}

async function newestBackup(dir: string, test: (name: string) => boolean) {
  let best: { name: string; mtime: number; size: number } | null = null;
  try {
    for (const name of await readdir(dir)) {
      if (!test(name)) continue;
      const info = await stat(path.join(dir, name));
      if (info.isFile() && (!best || info.mtimeMs > best.mtime)) {
        best = { name, mtime: info.mtimeMs, size: info.size };
      }
    }
  } catch {
    // Folder may not exist yet.
  }
  return best;
}

async function scanPendingForDestructive(pending: string[]): Promise<string[]> {
  const destructive: string[] = [];
  for (const name of pending) {
    const sqlPath = path.join(ROOT, 'prisma', 'migrations', name, 'migration.sql');
    try {
      const sql = await readFile(sqlPath, 'utf8');
      if (isDestructiveSql(sql)) destructive.push(name);
    } catch {
      // Missing file: let prisma migrate deploy report it.
    }
  }
  return destructive;
}

async function main() {
  // Guard: never run a reset from this script.
  if (isResetRequested(process.argv, process.env)) {
    console.error('STOP: a reset was requested. prisma migrate reset must never run against production.');
    process.exit(1);
  }

  if (!process.env.DATABASE_URL) {
    console.error('STOP: DATABASE_URL is not set.');
    process.exit(1);
  }

  // Verify the target database is reachable before doing anything else.
  try {
    await prisma.$queryRaw`SELECT 1`;
    console.log('Database connection verified.');
  } catch (error) {
    console.error('STOP: cannot reach the database.', error instanceof Error ? error.message : String(error));
    process.exit(1);
  }

  // Prevent concurrent migration runs against the same database.
  try {
    await prisma.$queryRaw`SELECT pg_try_advisory_lock(${LOCK_KEY}) AS locked`;
  } catch (error) {
    console.error('STOP: could not acquire the migration lock.', error instanceof Error ? error.message : String(error));
    process.exit(1);
  }

  try {
    const pending = await pendingMigrations();

    if (pending.length > 0) {
      console.log(`Pending migrations (${pending.length}):`);
      for (const name of pending) console.log(`  - ${name}`);

      // Destructive change guard.
      const destructive = await scanPendingForDestructive(pending);
      if (destructive.length > 0) {
        if (process.env.ALLOW_DESTRUCTIVE_MIGRATIONS === '1') {
          console.warn(`WARNING: destructive statements found in: ${destructive.join(', ')}. Continuing because ALLOW_DESTRUCTIVE_MIGRATIONS=1.`);
        } else {
          console.error(`STOP: destructive statements found in: ${destructive.join(', ')}.`);
          console.error('Review these migrations manually. To allow them, set ALLOW_DESTRUCTIVE_MIGRATIONS=1 after review.');
          process.exit(1);
        }
      }

      // Backup requirement.
      const maxAgeHours = Math.max(1, Number(process.env.MIGRATION_BACKUP_MAX_AGE_HOURS ?? 24) || 24);
      const since = Date.now() - maxAgeHours * 60 * 60 * 1000;
      const dump = await newestBackup(path.join(ROOT, 'backups'), (n) => n.endsWith('.dump'));
      const json = await newestBackup(path.join(ROOT, 'storage', 'backups'), (n) => /^backup-.*\.json$/.test(n));
      const newest = [dump, json].filter((v): v is { name: string; mtime: number; size: number } => !!v).sort((a, b) => b.mtime - a.mtime)[0];

      if (!newest || !isBackupFresh(newest.mtime, Date.now(), maxAgeHours, newest.size)) {
        if (process.env.ALLOW_MIGRATION_WITHOUT_BACKUP === '1') {
          console.warn('WARNING: no recent, non-empty backup found. Continuing because ALLOW_MIGRATION_WITHOUT_BACKUP=1.');
        } else {
          console.error(`STOP: ${pending.length} migration(s) are pending: ${pending.join(', ')}`);
          console.error(`No backup newer than ${maxAgeHours} hour(s) and non-empty was found in backups/ or storage/backups/.`);
          console.error('Make a backup first (npm run db:backup), then run npm run db:deploy again.');
          console.error('To skip this check, set ALLOW_MIGRATION_WITHOUT_BACKUP=1.');
          process.exit(1);
        }
      } else {
        console.log(`Recent backup found: ${newest.name} (${newest.size} bytes).`);
      }
    } else {
      console.log('No pending migrations.');
    }

    // Apply migrations.
    const result = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['prisma', 'migrate', 'deploy'], {
      cwd: ROOT,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
    if (result.status !== 0) {
      console.error('Migration command failed. Stopping.');
      process.exit(result.status ?? 1);
    }

    // Verify final state.
    const after = await pendingMigrations();
    if (after.length > 0) {
      console.error(`STOP: ${after.length} migration(s) still pending after deploy: ${after.join(', ')}`);
      process.exit(1);
    }
    console.log('All migrations applied successfully. Pending count: 0.');
  } finally {
    try {
      await prisma.$queryRaw`SELECT pg_advisory_unlock(${LOCK_KEY}) AS unlocked`;
    } catch {
      // Ignore unlock errors on exit.
    }
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
