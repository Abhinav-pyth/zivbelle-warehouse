import { execSync } from 'node:child_process';
import { resolveTestDatabaseUrl } from './test-env';

/** Applies migrations to the separate test database before the test files run. */
export default async function setup() {
  const url = resolveTestDatabaseUrl();
  const isSqlite = url.startsWith('file:');
  const cmd = isSqlite
    ? 'npx prisma db push --accept-data-loss --skip-generate'
    : 'npx prisma migrate deploy';
  execSync(cmd, {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: url, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
  });
}
