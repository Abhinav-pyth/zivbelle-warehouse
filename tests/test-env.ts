import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

/** Reads the project .env (if present) as a plain object. */
export function loadBaseEnv(): Record<string, string> {
  const file = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(file)) return {};
  return dotenv.parse(fs.readFileSync(file));
}

/**
 * Resolves the database URL for tests. It must point at a database whose name ends with "_test",
 * so a test run can never wipe the development or production database.
 * Priority: TEST_DATABASE_URL in the environment, TEST_DATABASE_URL in .env, DATABASE_URL from .env with "_test" appended.
 */
export function resolveTestDatabaseUrl(): string {
  const baseEnv = loadBaseEnv();
  const explicit = process.env.TEST_DATABASE_URL || baseEnv.TEST_DATABASE_URL;
  let raw = explicit || '';
  if (!raw) {
    const base = baseEnv.DATABASE_URL || process.env.DATABASE_URL;
    if (!base) raw = 'postgresql://postgres:postgres@127.0.0.1:5432/zivbelle_inventory_test?schema=public';
    else {
      const u = new URL(base);
      if (!u.pathname.endsWith('_test')) u.pathname = `${u.pathname}_test`;
      raw = u.toString();
    }
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`TEST_DATABASE_URL is not a valid URL: ${raw}`);
  }
  const dbName = url.pathname.replace(/^\//, '');
  if (!dbName.endsWith('_test')) {
    throw new Error(`Refusing to run tests: database name "${dbName}" must end with "_test".`);
  }
  return url.toString();
}
