import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { unlink } from 'fs/promises';
import path from 'path';
import { prisma } from '@/lib/db';
import { GET } from '@/app/api/files/[id]/route';
import { POST as uploadReceipt } from '@/app/api/expenses/receipt/route';
import { POST as cleanupAssets } from '@/app/api/products/image/cleanup/route';
import { auditFileAssets, createFileAsset } from '@/lib/file-assets';
import { backupDir, createBackup, readBackupFile, restoreBackup } from '@/lib/backup';
import { resetDatabase, seedBase } from './helpers';

vi.mock('@/lib/auth', () => ({
  requireApiUser: vi.fn(async () => ({ id: 'test-user', role: 'ADMIN' })),
}));
vi.mock('@/lib/audit', () => ({ auditSafe: vi.fn(async () => undefined) }));

const Pdf = `%PDF-1.4\n${'1 0 obj\n<< /Type /Catalog >>\nendobj\n'.repeat(20)}%%EOF\n`;
const pdfBytes = Buffer.from(Pdf, 'utf8');

function fileContext(id: string) {
  return { params: Promise.resolve({ id }) };
}

function postForm(url: string, form: FormData) {
  return new Request(`http://127.0.0.1${url}`, {
    method: 'POST',
    body: form,
    headers: { host: '127.0.0.1', origin: 'http://127.0.0.1' },
  });
}

beforeEach(async () => {
  await resetDatabase();
  await seedBase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('file assets flow', () => {
  it('uploads a receipt, serves it, and keeps it compressed in the database', async () => {
    const form = new FormData();
    form.set('file', new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' }), 'bill.pdf');
    const response = await uploadReceipt(postForm('/api/expenses/receipt', form));
    expect(response.status).toBe(200);
    const { url } = (await response.json()) as { url: string };
    const id = url.split('/').pop()!;

    const stored = await prisma.fileAsset.findUniqueOrThrow({ where: { id } });
    expect(stored.encoding).toBe('gzip');
    expect(stored.mimeType).toBe('application/pdf');
    expect(stored.sizeBytes).toBe(pdfBytes.byteLength);
    expect(stored.data!.byteLength).toBeLessThan(pdfBytes.byteLength);

    const fileResponse = await GET(new Request(`http://127.0.0.1${url}`), fileContext(id));
    expect(fileResponse.status).toBe(200);
    expect(Buffer.from(await fileResponse.arrayBuffer()).equals(pdfBytes)).toBe(true);
  });

  it('deletes unused file assets on cleanup and keeps used ones', async () => {
    const used = await createFileAsset({ fileName: 'used.pdf', mimeType: 'application/pdf', data: Uint8Array.from(pdfBytes) });
    const unused = await createFileAsset({ fileName: 'unused.pdf', mimeType: 'application/pdf', data: Uint8Array.from(pdfBytes) });
    await prisma.expense.create({
      data: { category: 'OFFICE', description: 'Paper', amount: 100, receiptUrl: `/api/files/${used.id}`, receiptName: 'used.pdf' },
    });

    const response = await cleanupAssets(postForm('/api/products/image/cleanup', new FormData()));
    expect(response.status).toBe(200);
    const result = (await response.json()) as { deleted: number; deletedFiles: string[] };
    expect(result.deleted).toBe(1);
    expect(result.deletedFiles).toEqual([unused.id]);
    expect(await prisma.fileAsset.findUnique({ where: { id: used.id } })).not.toBeNull();
    expect(await prisma.fileAsset.findUnique({ where: { id: unused.id } })).toBeNull();
  });

  it('restores a backup with a compressed file asset and serves it again', async () => {
    const asset = await createFileAsset({ fileName: 'restore.pdf', mimeType: 'application/pdf', data: Uint8Array.from(pdfBytes) });
    const info = await createBackup();
    const raw = await readBackupFile(info.fileName);
    try {
      await prisma.fileAsset.deleteMany();
      const result = await restoreBackup(raw);
      expect(result.rows).toBeGreaterThan(0);
      const restored = await prisma.fileAsset.findUniqueOrThrow({ where: { id: asset.id } });
      expect(restored.encoding).toBe('gzip');
      const response = await GET(new Request(`http://127.0.0.1/api/files/${asset.id}`), fileContext(asset.id));
      expect(response.status).toBe(200);
      expect(Buffer.from(await response.arrayBuffer()).equals(pdfBytes)).toBe(true);
    } finally {
      await unlink(path.join(backupDir(), info.fileName)).catch(() => undefined);
    }
  });

  it('rejects a corrupt backup before it replaces current data', async () => {
    const info = await createBackup();
    const raw = await readBackupFile(info.fileName);
    try {
      const payload = JSON.parse(raw) as { tables: Record<string, unknown[]> };
      payload.tables.fileAsset = [
        { id: 'bad', fileName: 'bad.pdf', mimeType: 'application/pdf', sizeBytes: 3, encoding: 'gzip', data: { __bytes: Buffer.from([1, 2, 3]).toString('base64') }, createdAt: new Date().toISOString() },
      ];
      await expect(restoreBackup(JSON.stringify(payload))).rejects.toMatchObject({ status: 422, code: 'INVALID_BACKUP' });
      const remaining = await prisma.user.findUnique({ where: { email: 'admin@test.local' } });
      expect(remaining).not.toBeNull();
    } finally {
      await unlink(path.join(backupDir(), info.fileName)).catch(() => undefined);
    }
  });

  it('rejects a backup that is missing a required table', async () => {
    const info = await createBackup();
    const raw = await readBackupFile(info.fileName);
    try {
      const payload = JSON.parse(raw) as { tables: Record<string, unknown[]> };
      delete payload.tables.user;
      await expect(restoreBackup(JSON.stringify(payload))).rejects.toMatchObject({ status: 422, code: 'INVALID_BACKUP' });
    } finally {
      await unlink(path.join(backupDir(), info.fileName)).catch(() => undefined);
    }
  });
});

describe('file asset check', () => {
  it('reports gzip, raw and corrupt rows', async () => {
    await createFileAsset({ fileName: 'good.pdf', mimeType: 'application/pdf', data: Uint8Array.from(pdfBytes) });
    await prisma.fileAsset.create({
      data: { fileName: 'legacy.pdf', mimeType: 'application/pdf', sizeBytes: 4, data: Uint8Array.from([1, 2, 3, 4]), encoding: 'raw' },
    });
    await prisma.fileAsset.create({
      data: { fileName: 'bad.pdf', mimeType: 'application/pdf', sizeBytes: 3, data: Uint8Array.from([1, 2, 3]), encoding: 'gzip' },
    });

    const report = await auditFileAssets();
    expect(report.total).toBe(3);
    expect(report.gzip).toBe(2);
    expect(report.raw).toBe(1);
    expect(report.corrupt).toHaveLength(1);
    expect(report.corrupt[0].fileName).toBe('bad.pdf');
  });
});
