import { execSync } from 'node:child_process';
import { resolveTestDatabaseUrl } from './test-env';

/** Applies migrations to the separate test database before the test files run. */
export default async function setup() {
  const url = resolveTestDatabaseUrl();
  execSync('npx prisma migrate deploy', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: url, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
  });
}
