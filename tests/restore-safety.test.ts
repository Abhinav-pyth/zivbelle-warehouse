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

  it('restores QR codes and scan records intact', async () => {
    const admin = await prisma.user.findFirstOrThrow({ where: { email: 'admin@test.local' } });
    const qr = await prisma.qrCode.create({
      data: {
        title: 'Restore QR',
        type: 'WEBSITE',
        payload: 'https://example.com',
        destinationUrl: 'https://example.com',
        isTracked: true,
        trackingCode: 'restoretesttrackingcode',
        variantBUrl: 'https://example.com/b',
        variantBWeight: 50,
        language: 'hi',
        approvalStatus: 'APPROVED',
        createdById: admin.id,
      },
    });
    const scan = await prisma.qrCodeScan.create({
      data: { qrCodeId: qr.id, source: 'instagram', device: 'mobile', variant: 'B' },
    });
    const backup = await createBackup();
    expect(backup.manifest.models.qrCode).toBe(1);
    expect(backup.manifest.models.qrCodeScan).toBe(1);
    const raw = await readBackupFile(backup.fileName);
    const payload = JSON.parse(raw);
    expect(payload.tables.qrCode).toHaveLength(1);
    expect(payload.tables.qrCodeScan).toHaveLength(1);

    await prisma.qrCodeScan.deleteMany();
    await prisma.qrCode.deleteMany();
    expect(await prisma.qrCode.count()).toBe(0);

    const req = new Request('http://127.0.0.1/api/backups/restore', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: raw, confirm: true, confirmText: 'RESTORE', preRestoreBackup: true }),
    });
    const res = await restore(req);
    expect(res.status).toBe(200);

    const restored = await prisma.qrCode.findUnique({ where: { id: qr.id }, include: { scans: true } });
    expect(restored).not.toBeNull();
    expect(restored?.title).toBe('Restore QR');
    expect(restored?.trackingCode).toBe('restoretesttrackingcode');
    expect(restored?.variantBUrl).toBe('https://example.com/b');
    expect(restored?.variantBWeight).toBe(50);
    expect(restored?.language).toBe('hi');
    expect(restored?.approvalStatus).toBe('APPROVED');
    expect(restored?.scans).toHaveLength(1);
    expect(restored?.scans[0].id).toBe(scan.id);
    expect(restored?.scans[0].source).toBe('instagram');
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
