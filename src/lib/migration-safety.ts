// Helpers for safe database migrations. These are pure functions so they can be
// unit-tested without a live database.

/** SQL statements that change or remove data or schema in a destructive way. */
const DESTRUCTIVE_PATTERNS: RegExp[] = [
  /\bDROP\s+TABLE\b/i,
  /\bDROP\s+COLUMN\b/i,
  /\bTRUNCATE\b/i,
  /\bDELETE\s+FROM\b/i,
  /\bALTER\s+TABLE\b[^;]*\bDROP\b/i,
];

/** Returns true when the given SQL contains a destructive statement. */
export function isDestructiveSql(sql: string): boolean {
  return DESTRUCTIVE_PATTERNS.some((pattern) => pattern.test(sql));
}

/** Returns true when a list of command-line args or env hints asks for a reset. */
export function isResetRequested(args: string[], env: Record<string, string | undefined> = {}): boolean {
  const joined = args.join(' ').toLowerCase();
  if (joined.includes('reset')) return true;
  if (env.PRISMA_MIGRATE_RESET === '1') return true;
  if (env.MIGRATE_RESET === '1') return true;
  return false;
}

/** Returns the migration folder names that are pending given applied names. */
export function pendingMigrationNames(allFolders: string[], applied: string[]): string[] {
  const appliedSet = new Set(applied);
  return allFolders.filter((name) => !appliedSet.has(name)).sort();
}

/** Returns true when a backup file is fresh enough and non-empty. */
export function isBackupFresh(mtimeMs: number, nowMs: number, maxAgeHours: number, sizeBytes: number): boolean {
  if (sizeBytes <= 0) return false;
  const maxAgeMs = Math.max(1, maxAgeHours) * 60 * 60 * 1000;
  return nowMs - mtimeMs <= maxAgeMs;
}
