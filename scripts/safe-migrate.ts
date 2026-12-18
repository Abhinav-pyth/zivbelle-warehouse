import 'dotenv/config';
import { spawnSync } from 'child_process';
import { readdir, stat } from 'fs/promises';
import path from 'path';
import { prisma } from '../src/lib/db';

const ROOT = process.cwd();

async function pendingMigrations() {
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
  const seen = new Set(applied);
  return folders.filter((name) => !seen.has(name)).sort();
}

async function newestFile(dir: string, test: (name: string) => boolean) {
  let best: { name: string; mtime: number } | null = null;
  try {
    for (const name of await readdir(dir)) {
      if (!test(name)) continue;
      const info = await stat(path.join(dir, name));
      if (info.isFile() && (!best || info.mtimeMs > best.mtime)) best = { name, mtime: info.mtimeMs };
    }
  } catch {
    // Folder may not exist yet.
  }
  return best;
}

async function main() {
  const pending = await pendingMigrations();
  if (pending.length > 0) {
    const maxAgeHours = Math.max(1, Number(process.env.MIGRATION_BACKUP_MAX_AGE_HOURS ?? 24) || 24);
    const since = Date.now() - maxAgeHours * 60 * 60 * 1000;
    const dump = await newestFile(path.join(ROOT, 'backups'), (n) => n.endsWith('.dump'));
    const json = await newestFile(path.join(ROOT, 'storage', 'backups'), (n) => /^backup-.*\.json$/.test(n));
    const newest = [dump, json].filter((v): v is { name: string; mtime: number } => !!v).sort((a, b) => b.mtime - a.mtime)[0];
    if (!newest || newest.mtime < since) {
      if (process.env.ALLOW_MIGRATION_WITHOUT_BACKUP === '1') {
        console.warn('WARNING: no recent backup found. Continuing because ALLOW_MIGRATION_WITHOUT_BACKUP=1.');
      } else {
        console.error(`STOP: ${pending.length} migration(s) are pending: ${pending.join(', ')}`);
        console.error(`No backup newer than ${maxAgeHours} hour(s) was found in backups/ or storage/backups/.`);
        console.error('Make a backup first (npm run db:backup or scripts/backup-db.sh), then run npm run db:deploy again.');
        console.error('To skip this check, set ALLOW_MIGRATION_WITHOUT_BACKUP=1.');
        process.exit(1);
      }
    } else {
      console.log(`Recent backup found: ${newest.name}`);
    }
  } else {
    console.log('No pending migrations.');
  }

  const result = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['prisma', 'migrate', 'deploy'], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
