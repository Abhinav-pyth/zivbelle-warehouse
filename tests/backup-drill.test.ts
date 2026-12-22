import { describe, expect, it } from 'vitest';
import { isSafeDrillTarget } from '@/lib/backup-drill';

describe('backup restore drill safety', () => {
  it('accepts a separate _drill database', () => {
    expect(isSafeDrillTarget('postgresql://u:p@h/db', 'postgresql://u:p@h/db_drill')).toBe(true);
  });

  it('rejects the same database', () => {
    expect(isSafeDrillTarget('postgresql://u:p@h/db', 'postgresql://u:p@h/db')).toBe(false);
  });

  it('rejects a production-looking target', () => {
    expect(isSafeDrillTarget('postgresql://u:p@h/db', 'postgresql://u:p@h/production')).toBe(false);
  });
});