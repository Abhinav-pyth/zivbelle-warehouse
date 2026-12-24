import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { createBackup, readBackupFile, restoreBackup, verifyBackupChecksum } from '@/lib/backup';

afterAll(async () => {
  await prisma.$disconnect();
});

describe('backup restore workflow', () => {
  it('creates a backup, verifies it, restores it, and keeps row counts stable', async () => {
    const created = await createBackup();
    expect(created.rows).toBeGreaterThan(0);
    const raw = await readBackupFile(created.fileName);
    expect(verifyBackupChecksum(raw)).toBe(true);

    const beforeUsers = await prisma.user.count();
    const result = await restoreBackup(raw);
    expect(result.rows).toBe(created.rows);
    expect(result.checksum).toBe(created.checksum);

    const afterUsers = await prisma.user.count();
    expect(afterUsers).toBe(beforeUsers);
  }, 180000);
});
