import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { unlink } from 'fs/promises';
import path from 'path';
import { prisma } from '@/lib/db';
import { createBackup, readBackupFile, restoreBackup, backupDir } from '@/lib/backup';
import { createFileAsset, decodeFileData, deleteFileAsset } from '@/lib/file-assets';
import { getDashboardData, parseDateRange } from '@/lib/dashboard';
import { toCsv } from '@/lib/tabular';
import { createTestProduct, placeOrder, resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('file storage', () => {
  it('stores, reads and deletes a compressed file asset in the database', async () => {
    const original = Uint8Array.from({ length: 100 }, () => 3);
    const asset = await createFileAsset({
      fileName: 'test-followup.webp',
      mimeType: 'image/webp',
      data: original,
    });
    const found = await prisma.fileAsset.findUnique({ where: { id: asset.id } });
    expect(found?.fileName).toBe('test-followup.webp');
    expect(found?.sizeBytes).toBe(100);
    expect(found?.encoding).toBe('gzip');
    expect(found!.data!.byteLength).toBeLessThan(100);
    expect(Array.from(decodeFileData(found!.data!, found!.encoding))).toEqual(Array.from(original));
    await deleteFileAsset(asset.id);
    expect(await prisma.fileAsset.count()).toBe(0);
  });

  it('includes file assets in a backup', async () => {
    await createFileAsset({
      fileName: 'bill-followup.pdf',
      mimeType: 'application/pdf',
      data: Uint8Array.from([5, 6, 7, 8]),
    });
    const info = await createBackup();
    const raw = await readBackupFile(info.fileName);
    const payload = JSON.parse(raw) as { tables: Record<string, { encoding: string; data: { __bytes: string } }[]> };
    expect(payload.tables.fileAsset).toHaveLength(1);
    expect(payload.tables.fileAsset[0].encoding).toBe('gzip');
    expect(typeof payload.tables.fileAsset[0].data.__bytes).toBe('string');
    await unlink(path.join(backupDir(), info.fileName));
  });

  it('includes customer follow-ups in a backup and restores them', async () => {
    const customer = await prisma.customer.create({
      data: { name: 'Follow-up Customer', phone: '9876543210', addressLine1: '1 Test Road', city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
    });
    const followUp = await prisma.customerFollowUp.create({
      data: { customerId: customer.id, title: 'Call about payment', dueDate: new Date(), createdById: fx.admin.id },
    });
    const info = await createBackup();
    try {
      const raw = await readBackupFile(info.fileName);
      expect((JSON.parse(raw) as { tables: Record<string, unknown[]> }).tables.customerFollowUp).toHaveLength(1);
      await prisma.customerFollowUp.deleteMany();
      await restoreBackup(raw);
      expect(await prisma.customerFollowUp.count()).toBe(1);
      expect((await prisma.customerFollowUp.findUnique({ where: { id: followUp.id } }))?.title).toBe('Call about payment');
    } finally {
      await unlink(path.join(backupDir(), info.fileName)).catch(() => undefined);
    }
  });
});

describe('alerts', () => {
  it('lists a low-stock item when available stock is at or below the reorder level', async () => {
    const product = await createTestProduct(fx, { designCode: '920', variants: [{ colour: 'Black', size: 'UK 5', openingStock: 2 }] });
    const variant = product.variants[0];
    await prisma.productVariant.update({ where: { id: variant.id }, data: { reorderLevel: 5 } });

    const data = await getDashboardData(parseDateRange());
    expect(data.lowStockItems.some((item) => item.variantId === variant.id)).toBe(true);
  });

  it('lists an order that has been unfinished for more than one day', async () => {
    const product = await createTestProduct(fx, { designCode: '921', variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }] });
    const order = await placeOrder(fx, { items: [{ sku: product.variants[0].sku, quantity: 1 }] });
    await prisma.order.update({
      where: { id: order.id },
      data: { orderDate: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000), status: 'NEW' },
    });

    const data = await getDashboardData(parseDateRange());
    expect(data.stuckOrders.some((item) => item.id === order.id)).toBe(true);
  });
});

describe('csv export', () => {
  it('builds CSV with headers, escaped values and rows', () => {
    const csv = toCsv(
      [{ key: 'name', label: 'Name' }, { key: 'note', label: 'Note' }],
      [{ name: 'Product A', note: 'has, comma' }, { name: 'Product B', note: 'plain' }],
    );
    expect(csv).toContain('Name,Note');
    expect(csv).toContain('Product A,"has, comma"');
    expect(csv).toContain('Product B,plain');
  });
});

describe('manufacturer payment totals', () => {
  it('sums expense amounts by manufacturer', async () => {
    const manufacturer = await prisma.manufacturer.create({ data: { name: 'Test Maker' } });
    await prisma.expense.createMany({
      data: [
        { category: 'MANUFACTURING', description: 'Payment 1', amount: 100, manufacturerId: manufacturer.id },
        { category: 'MANUFACTURING', description: 'Payment 2', amount: 250, manufacturerId: manufacturer.id },
        { category: 'OFFICE', description: 'Other expense', amount: 50 },
      ],
    });

    const totals = await prisma.expense.groupBy({
      by: ['manufacturerId'],
      where: { manufacturerId: { in: [manufacturer.id] } },
      _sum: { amount: true },
    });

    expect(totals).toHaveLength(1);
    expect(Number(totals[0]._sum.amount)).toBe(350);
  });
});