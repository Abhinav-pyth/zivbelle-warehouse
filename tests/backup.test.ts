import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import {
  BACKUP_MODELS,
  createBackup,
  validateBackupPayload,
  verifyBackupChecksum,
} from '@/lib/backup';
import { readBackupFile } from '@/lib/backup';

afterAll(async () => {
  await prisma.$disconnect();
});

describe('backup validation', () => {
  it('rejects a corrupted checksum', () => {
    const payload = {
      version: 1,
      createdAt: new Date().toISOString(),
      checksum: 'deadbeef',
      manifest: { version: 1, createdAt: new Date().toISOString(), checksum: 'deadbeef', storage: 'local', totalRows: 0, receiptFiles: 0, models: {} },
      tables: Object.fromEntries(BACKUP_MODELS.map((m) => [m, []])) as Record<string, unknown[]>,
      receipts: {},
    };
    // make tables for required models only minimal
    (payload.tables as Record<string, unknown[]>).role = [{ code: 'ADMIN' }];
    (payload.tables as Record<string, unknown[]>).user = [{ email: 'a@b.com', passwordHash: 'x', roleId: 'r' }];
    (payload.tables as Record<string, unknown[]>).warehouse = [{ id: 'w' }];
    (payload.tables as Record<string, unknown[]>).category = [{ id: 'c' }];
    expect(() => validateBackupPayload(payload)).toThrow();
  });

  it('detects a missing table', () => {
    const tables: Record<string, unknown[]> = {};
    for (const m of BACKUP_MODELS) tables[m] = [];
    delete tables.session;
    const payload = {
      version: 1,
      createdAt: new Date().toISOString(),
      tables,
      receipts: {},
    };
    expect(() => validateBackupPayload(payload)).toThrow(/session/i);
  });

  it('verifyBackupChecksum returns false for tampered content', () => {
    const raw = JSON.stringify({ version: 1, createdAt: new Date().toISOString(), checksum: 'abc', tables: {}, receipts: {} });
    expect(verifyBackupChecksum(raw)).toBe(false);
  });
});

describe('backup creation', () => {
  it('creates a backup with checksum and manifest including all models', async () => {
    const result = await createBackup();
    expect(result.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(result.manifest.models).toBeDefined();
    for (const model of BACKUP_MODELS) {
      expect(result.manifest.models[model]).toBeDefined();
    }
    const raw = await readBackupFile(result.fileName);
    expect(verifyBackupChecksum(raw)).toBe(true);
    const payload = JSON.parse(raw);
    expect(() => validateBackupPayload(payload)).not.toThrow();
  }, 120000);
});
