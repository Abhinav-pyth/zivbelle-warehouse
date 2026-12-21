import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { ApiError } from '@/lib/http';
import { resetDatabase, seedBase } from './helpers';

const authState: { user: { id: string; role: string } | null } = { user: null };

vi.mock('@/lib/auth', () => ({
  requireApiUser: vi.fn(async () => {
    if (!authState.user) throw new ApiError(403, 'Forbidden', 'FORBIDDEN');
    return authState.user;
  }),
}));

import { POST as restore } from '@/app/api/backups/restore/route';
import { POST as preview } from '@/app/api/backups/restore/preview/route';
import { createBackup, readBackupFile } from '@/lib/backup';

beforeEach(async () => {
  await resetDatabase();
  const fx = await seedBase();
  authState.user = { id: fx.admin.id, role: 'ADMIN' };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('restore safety', () => {
  it('blocks non-admin users', async () => {
    authState.user = null;
    const req = new Request('http://127.0.0.1/api/backups/restore', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: '{}', confirm: true, confirmText: 'RESTORE' }),
    });
    const res = await restore(req);
    expect(res.status).toBe(403);
  });

  it('requires confirmation fields', async () => {
    const backup = await createBackup();
    const raw = await readBackupFile(backup.fileName);
    const req = new Request('http://127.0.0.1/api/backups/restore', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: raw }),
    });
    const res = await restore(req);
    expect(res.status).toBe(422);
  });

  it('requires a pre-restore backup', async () => {
    const backup = await createBackup();
    const raw = await readBackupFile(backup.fileName);
    const req = new Request('http://127.0.0.1/api/backups/restore', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: raw, confirm: true, confirmText: 'RESTORE', preRestoreBackup: false }),
    });
    const res = await restore(req);
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.code).toBe('PRE_RESTORE_REQUIRED');
  });

  it('blocks production restore without authorization', async () => {
    const prevVercel = process.env.VERCEL;
    const prevSecret = process.env.PRODUCTION_RESTORE_SECRET;
    const prevAllowed = process.env.PRODUCTION_RESTORE_AUTHORIZED;
    process.env.VERCEL = '1';
    process.env.PRODUCTION_RESTORE_AUTHORIZED = 'true';
    process.env.PRODUCTION_RESTORE_SECRET = 'top-secret';

    const backup = await createBackup();
    const raw = await readBackupFile(backup.fileName);
    const req = new Request('http://127.0.0.1/api/backups/restore', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: raw, confirm: true, confirmText: 'RESTORE', preRestoreBackup: true }),
    });
    const res = await restore(req);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.code).toBe('PRODUCTION_RESTORE_BLOCKED');

    process.env.VERCEL = prevVercel;
    process.env.PRODUCTION_RESTORE_SECRET = prevSecret;
    process.env.PRODUCTION_RESTORE_AUTHORIZED = prevAllowed;
  });

  it('restores data into the test database with all safeguards', async () => {
    const backup = await createBackup();
    const raw = await readBackupFile(backup.fileName);
    // Mutate data.
    await prisma.warehouse.update({ where: { code: 'WH1' }, data: { name: 'CHANGED' } });
    const req = new Request('http://127.0.0.1/api/backups/restore', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: raw, confirm: true, confirmText: 'RESTORE', preRestoreBackup: true }),
    });
    const res = await restore(req);
    expect(res.status).toBe(200);
    const wh = await prisma.warehouse.findUnique({ where: { code: 'WH1' } });
    expect(wh?.name).not.toBe('CHANGED');
  }, 120000);

  it('preview returns backup metadata', async () => {
    const backup = await createBackup();
    const raw = await readBackupFile(backup.fileName);
    const req = new Request('http://127.0.0.1/api/backups/restore/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: raw }),
    });
    const res = await preview(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.integrityOk).toBe(true);
    expect(typeof body.totalRows).toBe('number');
    expect(body.recordCounts).toBeDefined();
  });
});
