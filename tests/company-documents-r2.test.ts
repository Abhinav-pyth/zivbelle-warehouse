import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { unlink } from 'fs/promises';
import path from 'path';
import { prisma } from '@/lib/db';
import { backupDir, createBackup, readBackupFile, restoreBackup } from '@/lib/backup';
import {
  deleteCompanyDocument, getCompanyDocumentFile, migrateCompanyDocumentsToR2, uploadCompanyDocument,
} from '@/lib/company-documents';
import { createGstShareLink } from '@/lib/gst-share';
import { GET as getSharedFile } from '@/app/api/share/gst-invoices/files/[id]/route';
import { resetDatabase, seedBase, type Fixture } from './helpers';

const r2Mock = vi.hoisted(() => {
  const store = new Map<string, Uint8Array>();
  const mimeTypes = new Map<string, string>();
  let available = true;
  let counter = 0;
  const api = {
    r2Available: async () => available,
    r2Configured: () => available,
    r2KeyFor: (fileName: string, folder = '') => `${folder ? `${folder}/` : ''}${++counter}-${fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`,
    uploadToR2: async (key: string, body: Uint8Array, mimeType: string) => {
      store.set(key, Uint8Array.from(body));
      mimeTypes.set(key, mimeType);
    },
    downloadFromR2: async (key: string) => {
      const value = store.get(key);
      return value ? Buffer.from(value) : null;
    },
    deleteFromR2: async (key: string) => {
      store.delete(key);
    },
    backupR2Key: (fileName: string) => `backups/${fileName}`,
    listBackupsInR2: async () => [...store.keys()]
      .filter((key) => key.startsWith('backups/'))
      .map((key) => key.slice('backups/'.length))
      .filter((name) => /^backup-[0-9TZ-]+\\.json$/.test(name)),
  };
  return {
    api,
    store,
    mimeTypes,
    setAvailable: (value: boolean) => { available = value; },
    reset: () => {
      store.clear();
      mimeTypes.clear();
      available = true;
      counter = 0;
    },
  };
});

vi.mock('@/lib/r2-storage', () => r2Mock.api);

let fx: Fixture;
const createdBackups: string[] = [];

beforeEach(async () => {
  r2Mock.reset();
  await resetDatabase();
  fx = await seedBase();
});

afterEach(async () => {
  while (createdBackups.length) await unlink(path.join(backupDir(), createdBackups.pop()!)).catch(() => undefined);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('company documents stored in R2', () => {
  it('stores the file bytes in R2, keeps metadata in the database, and deletes the object', async () => {
    const bytes = Buffer.from('%PDF-1.4 r2 document');
    const doc = await uploadCompanyDocument({ bytes, fileName: 'gst-filing.pdf', title: 'GST Filing', category: 'GST' }, fx.admin);

    const row = await prisma.companyDocument.findUniqueOrThrow({ where: { id: doc.id } });
    expect(row.storage).toBe('r2');
    expect(row.r2Key).toBeTruthy();
    expect(row.data).toBeNull();
    expect(row.sizeBytes).toBe(bytes.length);
    const stored = r2Mock.store.get(row.r2Key!);
    expect(stored).toBeTruthy();
    expect(Buffer.from(stored!).equals(bytes)).toBe(true);
    expect(r2Mock.mimeTypes.get(row.r2Key!)).toBe('application/pdf');

    const file = await getCompanyDocumentFile(doc.id);
    expect(file.data.equals(bytes)).toBe(true);

    await deleteCompanyDocument(doc.id, fx.admin);
    expect(r2Mock.store.has(row.r2Key!)).toBe(false);
    expect(await prisma.companyDocument.count()).toBe(0);
  });

  it('falls back to database storage when R2 is not available', async () => {
    r2Mock.setAvailable(false);
    const bytes = Buffer.from('hello local');
    const doc = await uploadCompanyDocument({ bytes, fileName: 'notes.txt', category: 'OTHER' }, fx.admin);
    const row = await prisma.companyDocument.findUniqueOrThrow({ where: { id: doc.id } });
    expect(row.storage).toBe('db');
    expect(row.r2Key).toBeNull();
    expect(row.data).not.toBeNull();
    expect((await getCompanyDocumentFile(doc.id)).data.toString()).toBe('hello local');
  });

  it('includes R2 file bytes in backups and uploads them again on restore', async () => {
    const bytes = Buffer.from('hello r2 backup');
    const doc = await uploadCompanyDocument({ bytes, fileName: 'notes.txt', category: 'OTHER' }, fx.admin);
    const info = await createBackup();
    createdBackups.push(info.fileName);
    const raw = await readBackupFile(info.fileName);
    const payload = JSON.parse(raw) as { tables: Record<string, Record<string, unknown>[]> };
    expect(payload.tables.companyDocument).toHaveLength(1);
    expect(payload.tables.companyDocument[0].data).toBeTruthy();

    r2Mock.store.clear();
    await prisma.companyDocument.deleteMany();
    await restoreBackup(raw);

    const restored = await prisma.companyDocument.findFirstOrThrow();
    expect(restored.storage).toBe('r2');
    expect(restored.data).toBeNull();
    expect(restored.r2Key).toBeTruthy();
    expect((await getCompanyDocumentFile(restored.id)).data.equals(bytes)).toBe(true);
    expect((await prisma.companyDocument.findUniqueOrThrow({ where: { id: doc.id } })).title).toBe('notes');
  });

  it('stores the backup file in R2 and reads it back there when no local copy exists', async () => {
    const info = await createBackup();
    createdBackups.push(info.fileName);
    await unlink(path.join(backupDir(), info.fileName)).catch(() => undefined);
    expect(r2Mock.store.has(`backups/${info.fileName}`)).toBe(true);
    const raw = await readBackupFile(info.fileName);
    expect(JSON.parse(raw).checksum).toBe(info.checksum);
  });

  it('moves legacy database-stored rows to R2 after a dry run', async () => {
    const row = await prisma.companyDocument.create({
      data: {
        title: 'Old document',
        category: 'OTHER',
        fileName: 'old.txt',
        mimeType: 'text/plain',
        sizeBytes: 5,
        data: new Uint8Array(Buffer.from('hello')),
        uploadedById: fx.admin.id,
      },
    });
    expect(row.storage).toBe('db');
    expect((await getCompanyDocumentFile(row.id)).data.toString()).toBe('hello');

    const dryRun = await migrateCompanyDocumentsToR2({ apply: false });
    expect(dryRun).toMatchObject({ total: 1, moved: 0 });
    expect((await prisma.companyDocument.findUniqueOrThrow({ where: { id: row.id } })).storage).toBe('db');

    const result = await migrateCompanyDocumentsToR2({ apply: true });
    expect(result.moved).toBe(1);
    expect(result.failed).toEqual([]);
    const after = await prisma.companyDocument.findUniqueOrThrow({ where: { id: row.id } });
    expect(after.storage).toBe('r2');
    expect(after.r2Key).toBeTruthy();
    expect(after.data).toBeNull();
    expect((await getCompanyDocumentFile(row.id)).data.toString()).toBe('hello');
  });

  it('serves R2-stored GST documents through the public share link', async () => {
    const gst = await uploadCompanyDocument({
      bytes: Buffer.from('%PDF-1.4 r2 gst invoice'),
      fileName: 'gst-invoice.pdf',
      title: 'GST Invoice',
      category: 'GST',
    }, fx.admin);
    const link = await createGstShareLink(fx.admin.id);
    const request = new Request(`http://127.0.0.1/api/share/gst-invoices/files/${gst.id}?token=${encodeURIComponent(link.token)}`);
    const response = await getSharedFile(request, { params: Promise.resolve({ id: gst.id }) });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe('%PDF-1.4 r2 gst invoice');
  });
});
