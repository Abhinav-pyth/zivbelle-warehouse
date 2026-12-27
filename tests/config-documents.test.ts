import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';
import { prisma } from '@/lib/db';
import { buildMenu, defaultAppConfig, mergeAppConfig } from '@/lib/app-config';
import { getAppConfig, resetAppConfig, saveAppConfig } from '@/lib/app-config-server';
import {
  deleteCompanyDocument, getCompanyDocumentFile, listCompanyDocuments, updateCompanyDocument, uploadCompanyDocument,
} from '@/lib/company-documents';
import { backupDir, createBackup, readBackupFile, restoreBackup } from '@/lib/backup';
import { unlink } from 'fs/promises';
import { expectApiError, resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;
const createdBackups: string[] = [];
const tempDirs: string[] = [];

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});

afterEach(async () => {
  while (createdBackups.length) await unlink(path.join(backupDir(), createdBackups.pop()!)).catch(() => undefined);
  while (tempDirs.length) await rm(tempDirs.pop()!, { recursive: true, force: true }).catch(() => undefined);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('app config', () => {
  it('applies menu labels, hidden flags and order, and always keeps the dashboard', () => {
    const config = mergeAppConfig(defaultAppConfig(), {
      appName: 'My Company ERP',
      brandWord: 'ACME',
      brandInitials: 'ac',
      menu: {
        products: { label: 'Items', order: 0 },
        reports: { hidden: true },
        dashboard: { hidden: true, label: 'Home' },
        unknown: { hidden: true },
      },
      groupLabels: { catalog: 'Stock room' },
      options: { landingPath: '/orders', showScanButton: false, backupAutoUpload: false, documentsMaxMb: 999 },
    });
    const menu = buildMenu(config);
    const catalog = menu.find((g) => g.key === 'catalog')!;
    expect(catalog.label).toBe('Stock room');
    expect(catalog.items[0].label).toBe('Items');
    const dashboard = menu.find((g) => g.key === 'home')!;
    expect(dashboard.items[0]).toMatchObject({ key: 'dashboard', label: 'Home' });
    const allKeys = menu.flatMap((g) => g.items.map((i) => i.key));
    expect(allKeys).not.toContain('reports');
    expect(allKeys).not.toContain('unknown');
    expect(config.options).toEqual({ landingPath: '/orders', showScanButton: false, backupAutoUpload: false, documentsMaxMb: 50 });
    expect(buildMenu(mergeAppConfig(defaultAppConfig(), { options: { landingPath: '/not-a-page' } })).find((g) => g.key === 'home')!.items[0].href).toBe('/dashboard');
  });

  it('saves to the database, overrides the property file, and resets back to the file', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ziv-config-'));
    tempDirs.push(dir);
    const file = path.join(dir, 'app.config.json');
    await writeFile(file, JSON.stringify({ appName: 'File App', brandWord: 'FILEBRAND', options: { landingPath: '/orders' } }), 'utf8');
    const oldFile = process.env.APP_CONFIG_FILE;
    const oldName = process.env.APP_NAME;
    process.env.APP_CONFIG_FILE = file;
    process.env.APP_NAME = 'Env App';
    try {
      const fromFile = await getAppConfig();
      expect(fromFile.appName).toBe('File App');
      expect(fromFile.brandWord).toBe('FILEBRAND');
      expect(fromFile.options.landingPath).toBe('/orders');

      const saved = mergeAppConfig(fromFile, { appName: 'Saved App', menu: { contacts: { hidden: true } }, options: { landingPath: '/documents', documentsMaxMb: 5 } });
      await saveAppConfig(saved, fx.admin.id);
      const fromDb = await getAppConfig();
      expect(fromDb.appName).toBe('Saved App');
      expect(fromDb.brandWord).toBe('FILEBRAND');
      expect(fromDb.menu.contacts?.hidden).toBe(true);
      expect(fromDb.options.landingPath).toBe('/documents');
      expect(fromDb.options.documentsMaxMb).toBe(5);

      const reset = await resetAppConfig();
      expect(reset.appName).toBe('File App');
      expect(reset.menu.contacts).toBeUndefined();
      expect(reset.options.landingPath).toBe('/orders');
    } finally {
      if (oldFile === undefined) delete process.env.APP_CONFIG_FILE; else process.env.APP_CONFIG_FILE = oldFile;
      if (oldName === undefined) delete process.env.APP_NAME; else process.env.APP_NAME = oldName;
    }
  });

  it('reads .env values when no file or database row exists', async () => {
    const old = process.env.BRAND_WORD;
    const oldMax = process.env.DOCUMENTS_MAX_MB;
    process.env.BRAND_WORD = 'ENVBRAND';
    process.env.DOCUMENTS_MAX_MB = '25';
    try {
      const config = await getAppConfig();
      expect(config.brandWord).toBe('ENVBRAND');
      expect(config.options.documentsMaxMb).toBe(25);
    } finally {
      if (old === undefined) delete process.env.BRAND_WORD; else process.env.BRAND_WORD = old;
      if (oldMax === undefined) delete process.env.DOCUMENTS_MAX_MB; else process.env.DOCUMENTS_MAX_MB = oldMax;
    }
  });
});

describe('company documents', () => {
  it('uploads, lists, downloads, edits and deletes a document', async () => {
    const bytes = Buffer.from('%PDF-1.4 test company document');
    const doc = await uploadCompanyDocument({ bytes, fileName: 'gst-certificate.pdf', title: 'GST Certificate', category: 'TAX', description: 'GSTIN proof' }, fx.admin);
    expect(doc.title).toBe('GST Certificate');
    expect(doc.category).toBe('TAX');
    expect(doc.mimeType).toBe('application/pdf');
    expect(doc.sizeBytes).toBe(bytes.length);
    expect((doc as unknown as Record<string, unknown>).data).toBeUndefined();

    const list = await listCompanyDocuments();
    expect(list.items).toHaveLength(1);
    const file = await getCompanyDocumentFile(doc.id);
    expect(file.fileName).toBe('gst-certificate.pdf');
    expect(file.data.equals(bytes)).toBe(true);

    const updated = await updateCompanyDocument(doc.id, { title: 'GST Registration', category: 'LEGAL' }, fx.manager);
    expect(updated.title).toBe('GST Registration');
    expect(updated.category).toBe('LEGAL');

    await deleteCompanyDocument(doc.id, fx.manager);
    expect((await listCompanyDocuments()).items).toHaveLength(0);
    await expectApiError(() => getCompanyDocumentFile(doc.id), 'DOCUMENT_NOT_FOUND', 404);
  });

  it('blocks staff, rejects unsupported files and enforces the configured size limit', async () => {
    await expectApiError(
      () => uploadCompanyDocument({ bytes: Buffer.from('x'), fileName: 'note.pdf' }, fx.staff),
      'FORBIDDEN', 403,
    );
    await expectApiError(
      () => uploadCompanyDocument({ bytes: Buffer.from('x'), fileName: 'virus.exe' }, fx.admin),
      'INVALID_FILE_TYPE', 422,
    );
    const oldMax = process.env.DOCUMENTS_MAX_MB;
    process.env.DOCUMENTS_MAX_MB = '1';
    try {
      await expectApiError(
        () => uploadCompanyDocument({ bytes: Buffer.alloc(1024 * 1024 + 1, 1), fileName: 'big.pdf' }, fx.admin),
        'FILE_TOO_LARGE', 422,
      );
    } finally {
      if (oldMax === undefined) delete process.env.DOCUMENTS_MAX_MB; else process.env.DOCUMENTS_MAX_MB = oldMax;
    }
    expect(await prisma.companyDocument.count()).toBe(0);
  });

  it('includes company documents in a backup file and restores them', async () => {
    const doc = await uploadCompanyDocument({ bytes: Buffer.from('hello company'), fileName: 'notes.txt', category: 'OTHER' }, fx.admin);
    const info = await createBackup();
    createdBackups.push(info.fileName);
    const raw = await readBackupFile(info.fileName);
    const payload = JSON.parse(raw) as { tables: Record<string, unknown[]> };
    expect(payload.tables.companyDocument).toHaveLength(1);
    await prisma.companyDocument.deleteMany();
    await restoreBackup(raw);
    const restored = await listCompanyDocuments();
    expect(restored.items).toHaveLength(1);
    const file = await getCompanyDocumentFile(restored.items[0]?.id ?? doc.id);
    expect(file.data.toString()).toBe('hello company');
  });
});
