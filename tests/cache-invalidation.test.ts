import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const cacheState = vi.hoisted(() => ({
  entries: new Map<string, { value: unknown; tags: string[] }>(),
  loaders: 0,
  revalidatedTags: [] as string[],
}));

vi.mock('next/cache', () => ({
  unstable_cache: (loader: () => Promise<unknown>, keys: string[], options?: { tags?: string[] }) => async () => {
    const key = keys.join('|');
    const hit = cacheState.entries.get(key);
    if (hit) return hit.value;
    cacheState.loaders += 1;
    const value = await loader();
    cacheState.entries.set(key, { value, tags: options?.tags ?? [] });
    return value;
  },
  revalidateTag: (tag: string) => {
    cacheState.revalidatedTags.push(tag);
    for (const [key, entry] of cacheState.entries) {
      if (entry.tags.includes(tag)) cacheState.entries.delete(key);
    }
  },
}));

import { prisma } from '@/lib/db';
import { getAlertsSummary } from '@/lib/alerts';
import { getDashboardData, parseDateRange } from '@/lib/dashboard';
import { resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
  cacheState.entries.clear();
  cacheState.loaders = 0;
  cacheState.revalidatedTags.length = 0;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('dashboard and alerts cache invalidation', () => {
  it('serves cached alerts until a stock mutation clears the dashboard tag', async () => {
    const first = await getAlertsSummary();
    const second = await getAlertsSummary();
    expect(first.total).toBe(0);
    expect(second.total).toBe(0);
    expect(cacheState.loaders).toBe(1);

    const customer = await prisma.customer.create({
      data: { name: 'Cache Customer', phone: '9876501234', addressLine1: '1 Road', city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
    });
    const variant = await prisma.product.create({
      data: {
        productCode: 'CACHE-P1', name: 'Cache Product', designCode: 'C1', categoryId: fx.categories.Flats.id,
        costPrice: 100, sellingPrice: 200, mrp: 250, hsnCode: '6402', gstRate: 5,
        variants: { create: { colourId: fx.colours.Black.id, sizeId: fx.sizes['UK 5'].id, sku: 'CACHE-SKU-1', barcodeValue: 'CACHE-BC-1', costPrice: 100, sellingPrice: 200, mrp: 250 } },
      },
      include: { variants: true },
    });
    // Creating a product invalidates the dashboard tag.
    expect(cacheState.revalidatedTags).toContain('dashboard');

    // Stock row that makes the SKU out of stock.
    await prisma.inventoryBalance.create({
      data: { variantId: variant.variants[0].id, warehouseId: fx.warehouseId, openingStock: 0, onHand: 0, reserved: 0, damaged: 0 },
    });
    cacheState.revalidatedTags.length = 0;

    // Direct stock mutation must invalidate and the next read must see the new value.
    await prisma.inventoryBalance.update({ where: { variantId: variant.variants[0].id }, data: { onHand: 0 } });
    expect(cacheState.revalidatedTags).toContain('dashboard');
    cacheState.revalidatedTags.length = 0;

    const afterStock = await getAlertsSummary();
    expect(afterStock.outOfStock).toBe(1);
    expect(cacheState.loaders).toBe(2);

    // Stuck order mutation invalidates too.
    await prisma.order.create({
      data: {
        orderNumber: 'CACHE-ORD-1',
        channelId: (await prisma.salesChannel.findFirstOrThrow({ where: { code: 'WEBSITE' } })).id,
        customerId: customer.id,
        orderDate: new Date(Date.now() - 3 * 86400000),
        status: 'NEW',
        paymentStatus: 'COD',
        subtotal: 100,
        totalAmount: 100,
      },
    });
    expect(cacheState.revalidatedTags).toContain('dashboard');
    cacheState.revalidatedTags.length = 0;

    const afterOrder = await getAlertsSummary();
    expect(afterOrder.stuckOrders).toBe(1);
    expect(cacheState.loaders).toBe(3);
  });

  it('reuses the cached dashboard and refreshes it after an order mutation', async () => {
    const range = parseDateRange();
    const first = await getDashboardData(range);
    const second = await getDashboardData(range);
    expect(second.metrics.todayOrders).toBe(first.metrics.todayOrders);
    expect(cacheState.loaders).toBe(1);

    const customer = await prisma.customer.create({
      data: { name: 'Dashboard Cache Customer', phone: '9876505678', addressLine1: '1 Road', city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
    });
    const channel = await prisma.salesChannel.findFirstOrThrow({ where: { code: 'WEBSITE' } });
    await prisma.order.create({
      data: {
        orderNumber: 'CACHE-ORD-TODAY', channelId: channel.id, customerId: customer.id, orderDate: new Date(),
        status: 'NEW', paymentStatus: 'COD', subtotal: 100, totalAmount: 100,
      },
    });
    expect(cacheState.revalidatedTags).toContain('dashboard');
    expect(cacheState.loaders).toBe(1);

    const refreshed = await getDashboardData(range);
    expect(refreshed.metrics.todayOrders).toBe(first.metrics.todayOrders + 1);
    expect(cacheState.loaders).toBe(2);
  });

  it('invalidates on invoice, payment and expense mutations', async () => {
    const invoice = await prisma.invoice.create({
      data: { invoiceNumber: 'CACHE-INV-1', customerName: 'Cache Co', invoiceDate: new Date(), dueDate: new Date(Date.now() + 86400000), status: 'SENT', subtotal: 100, totalAmount: 100 },
    });
    cacheState.revalidatedTags.length = 0;

    await prisma.invoicePayment.create({ data: { invoiceId: invoice.id, amount: 50, paidOn: new Date(), method: 'UPI' } });
    expect(cacheState.revalidatedTags).toContain('dashboard');

    cacheState.revalidatedTags.length = 0;
    await prisma.invoice.update({ where: { id: invoice.id }, data: { status: 'CANCELLED' } });
    expect(cacheState.revalidatedTags).toContain('dashboard');

    cacheState.revalidatedTags.length = 0;
    await prisma.expense.create({ data: { category: 'OFFICE', description: 'Cache expense', amount: 10, spentOn: new Date() } });
    expect(cacheState.revalidatedTags).toContain('dashboard');
  });
});
