import { describe, it, expect } from 'vitest';
import { isDestructiveSql, isResetRequested, pendingMigrationNames, isBackupFresh } from '@/lib/migration-safety';

describe('migration safety', () => {
  it('detects destructive SQL', () => {
    expect(isDestructiveSql('DROP TABLE "Foo";')).toBe(true);
    expect(isDestructiveSql('ALTER TABLE "Foo" DROP COLUMN bar;')).toBe(true);
    expect(isDestructiveSql('TRUNCATE "Foo";')).toBe(true);
    expect(isDestructiveSql('DELETE FROM "Foo";')).toBe(true);
    expect(isDestructiveSql('CREATE TABLE "Foo" (id int);')).toBe(false);
    expect(isDestructiveSql('ALTER TABLE "Foo" ADD COLUMN bar int;')).toBe(false);
  });

  it('detects reset requests', () => {
    expect(isResetRequested(['prisma', 'migrate', 'reset'])).toBe(true);
    expect(isResetRequested([], { PRISMA_MIGRATE_RESET: '1' })).toBe(true);
    expect(isResetRequested([], { MIGRATE_RESET: '1' })).toBe(true);
    expect(isResetRequested(['prisma', 'migrate', 'deploy'])).toBe(false);
    expect(isResetRequested([])).toBe(false);
  });

  it('computes pending migration names', () => {
    const all = ['a', 'b', 'c'];
    expect(pendingMigrationNames(all, ['a', 'c'])).toEqual(['b']);
    expect(pendingMigrationNames(all, [])).toEqual(['a', 'b', 'c']);
    expect(pendingMigrationNames(all, all)).toEqual([]);
  });

  it('checks backup freshness and non-empty size', () => {
    const now = 1_000_000;
    expect(isBackupFresh(now - 1000, now, 24, 100)).toBe(true);
    expect(isBackupFresh(now - 1000, now, 24, 0)).toBe(false);
    expect(isBackupFresh(now - 25 * 60 * 60 * 1000, now, 24, 100)).toBe(false);
  });
});
