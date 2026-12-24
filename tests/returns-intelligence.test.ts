import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { createReturn } from '@/lib/commerce';
import { dispatchOrder, markOrderDelivered, packOrderItem, pickOrderItem, reserveOrder } from '@/lib/orders';
import { computeReturnsIntelligence, getReturnsIntelligence, type IntelligenceReturn, type IntelligenceSale, type IntelligenceVariant } from '@/lib/returns-intelligence';
import { createTestProduct, placeOrder, resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function variant(overrides: Partial<IntelligenceVariant> = {}): IntelligenceVariant {
  return {
    sku: 'ZB-FL-101-BLK-05', costPrice: 100, colour: 'Black', size: 'UK 5',
    productId: 'p1', productName: 'Flats', designCode: '101', category: 'Flats', manufacturer: 'Wasim',
    ...overrides,
  };
}

function sale(qty: number, v: IntelligenceVariant): IntelligenceSale {
  return { variantId: `${v.productId}-${v.size}`, quantity: qty, variant: v };
}

function ret(qty: number, v: IntelligenceVariant, overrides: Partial<IntelligenceReturn> = {}): IntelligenceReturn {
  return { variantId: `${v.productId}-${v.size}`, quantity: qty, inspectedQty: qty, condition: 'RESALABLE', reasonCode: 'SIZE_TOO_SMALL', variant: v, ...overrides };
}

describe('returns intelligence calculation', () => {
  it('groups sold and returned units by product and size, with reasons and quality', () => {
    const small = variant({ size: 'UK 5' });
    const large = variant({ size: 'UK 6' });
    const other = variant({ productId: 'p2', productName: 'Heels', designCode: '301', category: 'Heels', manufacturer: 'Aamir', size: 'UK 7' });

    const result = computeReturnsIntelligence(
      [sale(10, small), sale(10, large), sale(3, other)],
      [
        ret(2, small),
        ret(1, large, { reasonCode: 'QUALITY_DEFECT', condition: 'DAMAGED' }),
        ret(1, other, { reasonCode: null }),
      ],
    );

    expect(result.soldUnits).toBe(23);
    expect(result.returnedUnits).toBe(4);
    expect(result.returnRate).toBe(17.4);
    expect(result.damagedUnits).toBe(1);
    expect(result.defectUnits).toBe(1);
    expect(result.estimatedCost).toBe(400);
    expect(result.unclassifiedUnits).toBe(1);

    // Product p1: 20 sold, 3 returned, rate 15%. Product p2: 3 sold, 1 returned, rate hidden (min sample 5).
    expect(result.products.map((p) => [p.productId, p.soldUnits, p.returnedUnits, p.returnRate, p.mainReason])).toEqual([
      ['p1', 20, 3, 15, 'Size too small'],
      ['p2', 3, 1, null, 'Not classified'],
    ]);

    // Size rows sorted by rate first, then returned units. UK 6 has 10% and UK 5 has 20%, so UK 5 first.
    expect(result.sizes.map((s) => [s.size, s.returnRate, s.mainReason])).toEqual([
      ['UK 5', 20, 'Size too small'],
      ['UK 6', 10, 'Quality defect'],
      ['UK 7', null, 'Not classified'],
    ]);

    expect(result.reasons.map((r) => [r.label, r.units, r.share])).toEqual([
      ['Size too small', 2, 50],
      ['Not classified', 1, 25],
      ['Quality defect', 1, 25],
    ]);

    expect(result.quality).toEqual([
      { productId: 'p1', productName: 'Flats', designCode: '101', manufacturer: 'Wasim', returnedUnits: 3, damagedUnits: 1, defectUnits: 1 },
    ]);
  });

  it('hides a return rate below the minimum sample and applies the search filter', () => {
    const v = variant();
    const result = computeReturnsIntelligence([sale(4, v)], [ret(1, v)], 'flats');
    expect(result.soldUnits).toBe(4);
    expect(result.products[0].returnRate).toBeNull();
    const none = computeReturnsIntelligence([sale(10, v)], [ret(2, v)], 'no-such-product');
    expect(none.soldUnits).toBe(0);
    expect(none.products).toHaveLength(0);
  });
});

async function deliveredOrder(sku: string, quantity: number, awb: string) {
  const order = await placeOrder(fx, { items: [{ sku, quantity }] });
  await reserveOrder(order.id, fx.manager);
  for (const item of order.items) await pickOrderItem(order.id, item.skuSnapshot, fx.staff, item.quantity);
  for (const item of order.items) await packOrderItem(order.id, item.skuSnapshot, fx.staff, item.quantity);
  await dispatchOrder(order.id, { courier: 'Delhivery', awbNumber: awb }, fx.manager);
  return markOrderDelivered(order.id, fx.manager);
}

describe('returns intelligence data loader', () => {
  it('counts delivered orders only and excludes rejected returns', async () => {
    const { variants } = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 20 }] });
    const sku = variants[0].sku;

    // Delivered order with a coded return.
    const delivered = await deliveredOrder(sku, 2, 'AWB-RI-0001');
    await createReturn({ orderId: delivered.id, reasonCode: 'SIZE_TOO_SMALL', items: [{ orderItemId: delivered.items[0].id, quantity: 1 }] }, fx.manager);

    // Delivered order with an old free-text return (not classified).
    const deliveredOld = await deliveredOrder(sku, 1, 'AWB-RI-0002');
    await createReturn({ orderId: deliveredOld.id, reason: 'Changed mind', items: [{ orderItemId: deliveredOld.items[0].id, quantity: 1 }] }, fx.manager);

    // Shipped but not delivered order: its sale must not count.
    const shipped = await placeOrder(fx, { items: [{ sku, quantity: 5 }] });
    await reserveOrder(shipped.id, fx.manager);
    for (const item of shipped.items) await pickOrderItem(shipped.id, item.skuSnapshot, fx.staff, item.quantity);
    for (const item of shipped.items) await packOrderItem(shipped.id, item.skuSnapshot, fx.staff, item.quantity);
    await dispatchOrder(shipped.id, { courier: 'Delhivery', awbNumber: 'AWB-RI-0003' }, fx.manager);

    // A rejected return on the delivered order must not count.
    const rejected = await createReturn({ orderId: delivered.id, reasonCode: 'OTHER', items: [{ orderItemId: delivered.items[0].id, quantity: 1 }] }, fx.manager);
    await prisma.return.update({ where: { id: rejected.id }, data: { status: 'REJECTED' } });

    const now = Date.now();
    const data = await getReturnsIntelligence(new Date(now - 24 * 60 * 60 * 1000), new Date(now + 24 * 60 * 60 * 1000));

    expect(data.soldUnits).toBe(3);
    expect(data.returnedUnits).toBe(2);
    expect(data.unclassifiedUnits).toBe(1);
    expect(data.products[0].returnRate).toBeNull();
    expect(data.reasons.map((r) => [r.label, r.units]).sort()).toEqual([['Not classified', 1], ['Size too small', 1]]);
  });
});
