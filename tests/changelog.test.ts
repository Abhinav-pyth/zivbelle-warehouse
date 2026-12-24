import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '@/lib/version';
import { CHANGELOG, CURRENT_RELEASE, validateChangelog } from '@/lib/changelog';

describe('changelog', () => {
  it('has an entry for the current app version', () => {
    expect(CURRENT_RELEASE).toBeDefined();
    expect(CURRENT_RELEASE?.version).toBe(APP_VERSION);
  });

  it('passes validation', () => {
    const result = validateChangelog();
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('latest entry matches the current version', () => {
    expect(CHANGELOG[0]?.version).toBe(APP_VERSION);
  });

  it('every entry has detailed, non-empty changes', () => {
    for (const entry of CHANGELOG) {
      expect(entry.changes.length).toBeGreaterThan(0);
      for (const change of entry.changes) {
        expect(change.trim().length).toBeGreaterThan(0);
      }
    }
  });
});