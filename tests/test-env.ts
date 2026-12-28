import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

/** Reads the project .env (if present) as a plain object. */
export function loadBaseEnv(): Record<string, string> {
  const file = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(file)) return {};
  return dotenv.parse(fs.readFileSync(file));
}

function isFileUrl(u: string): boolean {
  return u.trim().toLowerCase().startsWith('file:');
}

/** Derives a sibling test database file URL from a SQLite file URL. */
function deriveTestFileUrl(base: string): string {
  const prefix = base.slice(0, base.toLowerCase().indexOf('file:') + 'file:'.length);
  const rest = base.slice(prefix.length);
  // Insert "_test" before the final extension (if any).
  const m = rest.match(/^(.*?)(\.[^./\\]+)?$/);
  const stem = m ? m[1] : rest;
  const ext = m && m[2] ? m[2] : '';
  if (stem.endsWith('_test')) return base;
  return `${prefix}${stem}_test${ext}`;
}

/** Resolves the database URL for tests. */
export function resolveTestDatabaseUrl(): string {
  const baseEnv = loadBaseEnv();
  const explicit = process.env.TEST_DATABASE_URL || baseEnv.TEST_DATABASE_URL;
  let raw = explicit || '';
  if (!raw) {
    const base = baseEnv.DATABASE_URL || process.env.DATABASE_URL;
    if (!base) raw = 'postgresql://postgres:postgres@127.0.0.1:5432/zivbelle_inventory_test?schema=public';
    else if (isFileUrl(base)) {
      raw = deriveTestFileUrl(base);
    } else {
      const u = new URL(base);
      if (!u.pathname.endsWith('_test')) u.pathname = `${u.pathname}_test`;
      raw = u.toString();
    }
  }

  if (isFileUrl(raw)) {
    const filePath = raw.slice('file:'.length);
    const name = filePath.split(/[\\/]/).pop() || '';
    const stem = name.replace(/\.[^.]*$/, '');
    if (!stem.endsWith('_test')) {
      throw new Error(`Refusing to run tests: database name "${name}" must end with "_test".`);
    }
    return raw;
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
