import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrderStatus } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getAlertsSummary } from '@/lib/alerts';
import { getDashboardData, parseDateRange } from '@/lib/dashboard';
import { listCustomers } from '@/lib/customers';
import { getInvoiceSummary, listInvoices } from '@/lib/invoices';
import { globalSearch } from '@/lib/search';
import { searchVariants } from '@/lib/variant-search';
import { apiFetch } from '@/lib/client';
import { createFollowUp, dueDateInputValue } from '@/lib/customers';
import { createTestProduct, placeOrder, resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;
let orderCounter = 0;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function makeCustomer(name: string) {
  return prisma.customer.create({
    data: { name, phone: `98${String(100000000 + Math.abs(name.length * 7919)).slice(-8)}`, email: `${name.replace(/\W+/g, '').toLowerCase()}@test.local`, addressLine1: '1 Test Road', city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' },
  });
}

async function makeOrder(opts: { customerId: string; orderDate: Date; status?: OrderStatus; amount?: number; orderNumber?: string }) {
  const channel = await prisma.salesChannel.findFirstOrThrow({ where: { code: 'WEBSITE' } });
  orderCounter += 1;
  const amount = opts.amount ?? 100;
  return prisma.order.create({
    data: {
      orderNumber: opts.orderNumber ?? `PERF-T-${orderCounter}`,
      channelId: channel.id,
      customerId: opts.customerId,
      orderDate: opts.orderDate,
      status: opts.status ?? 'NEW',
      paymentStatus: 'COD',
      subtotal: amount,
      totalAmount: amount,
    },
  });
}

describe('alerts summary accuracy', () => {
  it('returns the same counts as the dashboard for stock, stuck orders, returns and follow-ups', async () => {
    const product = await createTestProduct(fx, {
      designCode: '860',
      name: 'Alerts Summary Product',
      variants: [
        { colour: 'Black', size: 'UK 5', openingStock: 1 },
        { colour: 'Beige', size: 'UK 5', openingStock: 0 },
        { colour: 'White', size: 'UK 5', openingStock: 20 },
      ],
    });
    const sku = product.variants[0].sku;
    const order = await placeOrder(fx, { items: [{ sku, quantity: 1 }] });
    await prisma.return.create({ data: { returnNumber: 'RET-PERF-1', orderId: order.id, status: 'RECEIVED', reason: 'Test', createdById: fx.admin.id } });
    await prisma.return.create({ data: { returnNumber: 'RET-PERF-2', orderId: order.id, status: 'REQUESTED', reason: 'Test', createdById: fx.admin.id } });
    await createFollowUp({ customerId: order.customerId, title: 'Due today', dueDate: dueDateInputValue(new Date()), createdById: fx.admin.id });
    await createFollowUp({ customerId: order.customerId, title: 'Future', dueDate: dueDateInputValue(new Date(Date.now() + 5 * 86400000)), createdById: fx.admin.id });

    const customer = await makeCustomer('Stuck Alert Customer');
    const DAY = 86400000;
    await makeOrder({ customerId: customer.id, orderDate: new Date(Date.now() - 2 * DAY), status: 'PACKED' });
    await makeOrder({ customerId: customer.id, orderDate: new Date(Date.now() - 8 * DAY), status: 'SHIPPED' });

    const alerts = await getAlertsSummary();
    const dashboard = await getDashboardData(parseDateRange());

    expect(alerts.outOfStock).toBe(1);
    expect(alerts.lowStock).toBe(1);
    expect(alerts.healthyStock).toBe(1);
    expect(alerts.reorderRequired).toBe(2);
    expect(alerts.pendingInspection).toBe(1);
    expect(alerts.followUpsDueToday).toBe(1);
    expect(alerts.stuckOrders).toBe(2);
    expect(alerts.total).toBe(1 + 1 + 2 + 1 + 1);

    expect(alerts.outOfStock).toBe(dashboard.metrics.outOfStockSkus);
    expect(alerts.lowStock).toBe(dashboard.metrics.lowStockSkus);
    expect(alerts.healthyStock).toBe(dashboard.metrics.healthyStockSkus);
    expect(alerts.reorderRequired).toBe(dashboard.metrics.reorderRequiredSkus);
    expect(alerts.pendingInspection).toBe(dashboard.metrics.pendingInspection);
    expect(alerts.followUpsDueToday).toBe(dashboard.metrics.followUpsDueToday);
    expect(alerts.stuckOrders).toBe(dashboard.metrics.stuckOrdersTotal);
  });

  it('applies each stuck-order age threshold per status', async () => {
    const customer = await makeCustomer('Stuck Threshold Customer');
    const HOUR = 3600000;
    const DAY = 24 * HOUR;
    const stuckNew = await makeOrder({ customerId: customer.id, orderDate: new Date(Date.now() - 25 * HOUR), status: 'NEW' });
    const stuckPacked = await makeOrder({ customerId: customer.id, orderDate: new Date(Date.now() - 3 * DAY), status: 'PACKED' });
    const stuckShipped = await makeOrder({ customerId: customer.id, orderDate: new Date(Date.now() - 8 * DAY), status: 'SHIPPED' });
    await makeOrder({ customerId: customer.id, orderDate: new Date(Date.now() - 30 * HOUR), status: 'PACKED' });
    await makeOrder({ customerId: customer.id, orderDate: new Date(Date.now() - 3 * DAY), status: 'SHIPPED' });
    await makeOrder({ customerId: customer.id, orderDate: new Date(Date.now() - 10 * DAY), status: 'DELIVERED' });
    await makeOrder({ customerId: customer.id, orderDate: new Date(Date.now() - 30 * HOUR), status: 'CANCELLED' });

    const alerts = await getAlertsSummary();
    expect(alerts.stuckOrders).toBe(3);

    const dashboard = await getDashboardData(parseDateRange(), false);
    expect(dashboard.metrics.stuckOrdersTotal).toBe(3);
    expect(dashboard.stuckOrders.map((o) => o.id).sort()).toEqual([stuckNew.id, stuckPacked.id, stuckShipped.id].sort());
    expect(dashboard.stuckOrders.every((o) => o.ageDays >= 1)).toBe(true);
  });
});

describe('dashboard aggregation', () => {
  it('groups orders by Asia/Kolkata business day and its date range', async () => {
    const customer = await makeCustomer('Timezone Customer');
    // 2026-12-19T18:29Z = 2026-12-19 23:59 IST (outside the range)
    await makeOrder({ customerId: customer.id, orderDate: new Date('2026-12-19T18:29:00.000Z'), orderNumber: 'TZ-1' });
    // 2026-12-19T18:31Z = 2026-12-20 00:01 IST (inside)
    await makeOrder({ customerId: customer.id, orderDate: new Date('2026-12-19T18:31:00.000Z'), orderNumber: 'TZ-2', amount: 150 });
    // 2026-12-20T18:29Z = 2026-12-20 23:59 IST (inside)
    await makeOrder({ customerId: customer.id, orderDate: new Date('2026-12-20T18:29:00.000Z'), orderNumber: 'TZ-3', amount: 50 });
    // 2026-12-20T18:31Z = 2026-12-21 00:01 IST (outside)
    await makeOrder({ customerId: customer.id, orderDate: new Date('2026-12-20T18:31:00.000Z'), orderNumber: 'TZ-4' });

    const range = parseDateRange('2026-12-20', '2026-12-20');
    const data = await getDashboardData(range, true);
    expect(data.range).toEqual({ from: '2026-12-20', to: '2026-12-20' });
    expect(data.charts.ordersByDay).toEqual([{ date: '2026-12-20', orders: 2, value: 200 }]);
    expect(data.metrics.rangeOrderCount).toBe(2);
    expect(data.metrics.rangeOrderValue).toBe(200);
  });

  it('aggregates sales by category, moving products and financial summary in SQL', async () => {
    const product = await createTestProduct(fx, {
      designCode: '861',
      name: 'Dashboard Aggregate Shoe',
      category: 'Sneakers',
      variants: [{ colour: 'Black', size: 'UK 5', openingStock: 10 }, { colour: 'Beige', size: 'UK 5', openingStock: 10 }],
    });
    const slowProduct = await createTestProduct(fx, { designCode: '862', name: 'Slow Mover Shoe', category: 'Heels' });
    const sku = product.variants[0].sku;
    await placeOrder(fx, { items: [{ sku, quantity: 3 }] });
    await placeOrder(fx, { items: [{ sku, quantity: 2 }] });

    const invoice = await prisma.invoice.create({
      data: {
        invoiceNumber: 'PERF-INV-1', customerName: 'Agg Customer', invoiceDate: new Date(), dueDate: new Date(Date.now() + 5 * 86400000),
        status: 'SENT', subtotal: 1000, gstAmount: 0, totalAmount: 1000,
      },
    });
    await prisma.invoicePayment.create({ data: { invoiceId: invoice.id, amount: 400, paidOn: new Date(), method: 'UPI' } });
    await prisma.expense.create({ data: { category: 'OFFICE', description: 'Test expense', amount: 250, spentOn: new Date() } });

    const data = await getDashboardData(parseDateRange());
    expect(data.charts.salesByCategory.find((c) => c.category === 'Sneakers')).toMatchObject({ units: 5, revenue: 5 * 799 });
    expect(data.charts.fastMoving[0]).toMatchObject({ productId: product.product.id, name: 'Dashboard Aggregate Shoe', unitsSold: 5 });
    expect(data.charts.slowMoving.some((p) => p.productId === slowProduct.product.id)).toBe(true);

    const summary = await getInvoiceSummary();
    expect(data.metrics.outstandingInvoices).toBe(summary.outstanding);
    expect(data.metrics.outstandingInvoices).toBe(600);
    expect(data.metrics.draftInvoices).toBe(summary.draftCount);
    expect(data.metrics.totalExpenses).toBe(250);
  });
});

describe('global search limits and cancellation', () => {
  it('caps results per group and across all groups, and ignores short queries', async () => {
    const customer = await makeCustomer('TokenX Customer 0');
    for (let i = 1; i <= 9; i += 1) {
      await prisma.customer.create({ data: { name: `TokenX Customer ${i}`, phone: `98${String(200000000 + i)}`, addressLine1: '1 Road', city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' } });
      await prisma.product.create({ data: { productCode: `TOK-P-${i}`, name: `TokenX Product ${i}`, designCode: `TX${i}`, categoryId: fx.categories.Flats.id, costPrice: 100, sellingPrice: 200, mrp: 250, hsnCode: '6402', gstRate: 5 } });
      await prisma.supplier.create({ data: { name: `TokenX Supplier ${i}` } });
      await makeOrder({ customerId: customer.id, orderDate: new Date(), orderNumber: `TOK-ORD-${i}` });
    }
    const product = await createTestProduct(fx, { designCode: '865', name: 'TokenX Base Product' });
    const tokenCombos = [
      ['Black', 'UK 6'], ['Black', 'UK 7'], ['Black', 'UK 8'], ['Beige', 'UK 5'],
      ['Beige', 'UK 6'], ['Beige', 'UK 7'], ['Beige', 'UK 8'],
    ] as const;
    for (let i = 1; i <= 7; i += 1) {
      const [colour, size] = tokenCombos[i - 1];
      await prisma.productVariant.create({
        data: { productId: product.product.id, colourId: fx.colours[colour].id, sizeId: fx.sizes[size].id, sku: `TOK-SKU-TokenX-${i}`, barcodeValue: `BC-TokenX-${i}`, costPrice: 100, sellingPrice: 200, mrp: 250 },
      });
    }

    const result = await globalSearch('TokenX');
    expect(result.groups.length).toBeGreaterThan(0);
    for (const group of result.groups) expect(group.items.length).toBeLessThanOrEqual(6);
    const total = result.groups.reduce((sum, g) => sum + g.items.length, 0);
    expect(total).toBe(25);
    expect(result.groups.at(-1)!.items.length).toBe(1);

    const small = await globalSearch('TokenX', 4);
    expect(small.groups.reduce((sum, g) => sum + g.items.length, 0)).toBe(4);

    const tooShort = await globalSearch('T');
    expect(tooShort.groups).toEqual([]);
  });

  it('cancels an outdated search request with AbortController', async () => {
    const originalFetch = global.fetch;
    try {
      global.fetch = vi.fn((_input: string | URL | Request, init?: RequestInit) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
      })) as unknown as typeof fetch;
      const controller = new AbortController();
      const pending = apiFetch('/api/search?q=ol', { signal: controller.signal });
      controller.abort();
      await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      expect(global.fetch).toHaveBeenCalledTimes(1);
    } finally {
      global.fetch = originalFetch;
    }
  });
});

describe('product SKU autocomplete', () => {
  it('finds active variants by SKU, barcode or product name and keeps the result small', async () => {
    const product = await createTestProduct(fx, {
      designCode: '870',
      name: 'Autocomplete Runner',
      variants: [
        { colour: 'Black', size: 'UK 5', openingStock: 3 },
        { colour: 'Black', size: 'UK 6', openingStock: 0 },
        { colour: 'Beige', size: 'UK 5', openingStock: 7 },
      ],
    });
    const black5 = product.variants.find((v) => v.sku === 'ZB-FL-870-BLK-05')!;
    const black6 = product.variants.find((v) => v.sku === 'ZB-FL-870-BLK-06')!;
    expect(black5).toBeDefined();

    const byName = await searchVariants('Autocomplete');
    expect(byName).toHaveLength(3);
    expect(byName.find((v) => v.id === black5.id)).toMatchObject({ sku: 'ZB-FL-870-BLK-05', sellingPrice: 799, available: 3 });
    expect(byName[0].label).toContain('Autocomplete Runner');

    const bySku = await searchVariants('ZB-FL-870-BLK-05');
    expect(bySku[0].sku).toBe('ZB-FL-870-BLK-05');
    expect(bySku[0].available).toBe(3);
    expect(bySku[0].label).toBe('Autocomplete Runner · Black / UK 5');

    const limited = await searchVariants('ZB-FL-870', 2);
    expect(limited).toHaveLength(2);

    expect(await searchVariants('%')).toEqual([]);
    expect(await searchVariants('_')).toEqual([]);
    expect(await searchVariants('   ')).toEqual([]);

    await prisma.productVariant.update({ where: { id: black6.id }, data: { isActive: false } });
    expect(await searchVariants('Autocomplete')).toHaveLength(2);

    await prisma.product.update({ where: { id: product.product.id }, data: { isActive: false } });
    expect(await searchVariants('Autocomplete')).toEqual([]);
  });

  it('returns at most 25 variants', async () => {
    const combos = [
      ['Black', 'UK 5'], ['Black', 'UK 6'], ['Black', 'UK 7'], ['Black', 'UK 8'],
      ['Beige', 'UK 5'], ['Beige', 'UK 6'], ['Beige', 'UK 7'], ['Beige', 'UK 8'],
      ['White', 'UK 5'], ['White', 'UK 6'], ['White', 'UK 7'], ['White', 'UK 8'],
      ['Tan', 'UK 5'], ['Tan', 'UK 6'], ['Tan', 'UK 7'],
    ] as const;
    let n = 0;
    for (const suffix of ['A', 'B']) {
      const p = await prisma.product.create({ data: { productCode: `BULK-${suffix}`, name: `BulkToken Auto ${suffix}`, designCode: `BK${suffix}`, categoryId: fx.categories.Flats.id, costPrice: 100, sellingPrice: 799, mrp: 999, hsnCode: '6402', gstRate: 5 } });
      await prisma.productVariant.createMany({
        data: combos.map(([colour, size]) => {
          n += 1;
          return { productId: p.id, colourId: fx.colours[colour].id, sizeId: fx.sizes[size].id, sku: `BULK-${suffix}-${String(n).padStart(2, '0')}`, barcodeValue: `BULKBC-${suffix}-${String(n).padStart(2, '0')}`, costPrice: 100, sellingPrice: 799, mrp: 999 };
        }),
      });
    }
    const results = await searchVariants('BulkToken', 100);
    expect(results).toHaveLength(25);
  });
});

describe('customer and invoice pagination', () => {
  it('paginates customers with stable ordering, totals and search', async () => {
    await prisma.customer.createMany({
      data: Array.from({ length: 30 }, (_, i) => ({
        name: `Page Customer ${String(i + 1).padStart(2, '0')}`,
        phone: `98${String(300000000 + i)}`,
        email: `page${i + 1}@test.local`,
        addressLine1: '1 Road',
        city: 'Indore',
        state: 'Madhya Pradesh',
        pincode: '452001',
      })),
    });
    const page1 = await listCustomers({ page: 1, pageSize: 25 });
    expect(page1.total).toBe(30);
    expect(page1.totalPages).toBe(2);
    expect(page1.items).toHaveLength(25);
    expect(page1.items[0].name).toBe('Page Customer 01');
    expect(page1.items[0]).toMatchObject({ orderCount: 0, totalSpent: 0 });
    expect(page1.items[0].lastOrderDate).toBeNull();

    const page2 = await listCustomers({ page: 2, pageSize: 25 });
    expect(page2.items).toHaveLength(5);
    expect(page2.items[0].name).toBe('Page Customer 26');
    expect(new Set([...page1.items, ...page2.items].map((c) => c.id)).size).toBe(30);

    const search = await listCustomers({ search: 'Page Customer 0', page: 1, pageSize: 25 });
    expect(search.total).toBe(9);
    expect(search.items.map((c) => c.name)).toEqual([
      'Page Customer 01', 'Page Customer 02', 'Page Customer 03', 'Page Customer 04', 'Page Customer 05',
      'Page Customer 06', 'Page Customer 07', 'Page Customer 08', 'Page Customer 09',
    ]);
  });

  it('paginates invoices and keeps the summary unaffected by list filters', async () => {
    await prisma.invoice.createMany({
      data: Array.from({ length: 30 }, (_, i) => ({
        invoiceNumber: `PG-INV-${String(i + 1).padStart(3, '0')}`,
        customerName: `Page Invoice Customer ${i + 1}`,
        invoiceDate: new Date(),
        dueDate: new Date(Date.now() + 5 * 86400000),
        status: 'DRAFT' as const,
        subtotal: 100,
        gstAmount: 0,
        totalAmount: 100,
      })),
    });
    const overdue = await prisma.invoice.create({
      data: { invoiceNumber: 'PG-INV-901', customerName: 'Overdue Co', invoiceDate: new Date(Date.now() - 20 * 86400000), dueDate: new Date(Date.now() - 5 * 86400000), status: 'SENT', subtotal: 500, gstAmount: 0, totalAmount: 500 },
    });
    const partial = await prisma.invoice.create({
      data: { invoiceNumber: 'PG-INV-902', customerName: 'Partial Co', invoiceDate: new Date(), dueDate: new Date(Date.now() + 5 * 86400000), status: 'SENT', subtotal: 300, gstAmount: 0, totalAmount: 300 },
    });
    await prisma.invoicePayment.create({ data: { invoiceId: partial.id, amount: 100, paidOn: new Date(), method: 'UPI' } });

    const page1 = await listInvoices({ page: 1, pageSize: 25 });
    expect(page1.total).toBe(32);
    expect(page1.totalPages).toBe(2);
    expect(page1.items).toHaveLength(25);
    const page2 = await listInvoices({ page: 2, pageSize: 25 });
    expect(page2.items).toHaveLength(7);
    expect(new Set([...page1.items, ...page2.items].map((i) => i.id)).size).toBe(32);

    const summary = await getInvoiceSummary();
    expect(summary).toEqual({ outstanding: 700, overdue: 500, paidThisMonth: 100, draftCount: 30 });
    expect(page1.summary).toEqual(summary);
    expect(page2.summary).toEqual(summary);

    const filtered = await listInvoices({ search: 'PG-INV-001', page: 1, pageSize: 25 });
    expect(filtered.total).toBe(1);
    expect(filtered.items[0].invoiceNumber).toBe('PG-INV-001');
    expect(filtered.summary).toEqual(summary);

    const overdueOnly = await listInvoices({ state: 'OVERDUE' });
    expect(overdueOnly.items.map((i) => i.id)).toEqual([overdue.id]);
    expect(overdueOnly.summary.outstanding).toBe(700);
  });
});

describe('timezone follow-up boundaries', () => {
  it('counts a follow-up due today in Asia/Kolkata even after UTC midnight', async () => {
    const product = await createTestProduct(fx, { designCode: '875', name: 'Followup TZ Product', variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }] });
    const order = await placeOrder(fx, { items: [{ sku: product.variants[0].sku, quantity: 1 }] });
    // 20:00 UTC is 01:30 IST on the next calendar day.
    const fixedUtc = new Date('2026-12-22T20:00:00.000Z');
    await prisma.customerFollowUp.create({ data: { customerId: order.customerId, title: 'IST next day', dueDate: new Date('2026-12-22T12:00:00.000Z') } });
    const { getDueFollowUps } = await import('@/lib/customers');
    const due = await getDueFollowUps(20, fixedUtc);
    expect(due.count).toBe(1);
    expect(due.items[0].overdue).toBe(true);
    expect(dueDateInputValue(fixedUtc)).toBe('2026-12-23');
  });
});
