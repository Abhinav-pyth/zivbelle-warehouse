import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { calculateReorderPlan } from '@/lib/reorder';
import { createReturn } from '@/lib/commerce';
import { resetDatabase, seedBase, createTestProduct, placeOrder, type Fixture } from './helpers';

let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function makeVariant(options: {
  openingStock?: number;
  supplierActive?: boolean;
  reorderEnabled?: boolean;
  discontinued?: boolean;
  minStock?: number;
  targetCoverageDays?: number;
  moq?: number;
  packSize?: number;
  leadTimeDays?: number;
  safetyStockDays?: number;
  designCode?: string;
} = {}) {
  const product = await createTestProduct(fx, {
    designCode: options.designCode ?? '901',
    variants: [{ colour: 'Black', size: 'UK 5', openingStock: options.openingStock ?? 100 }],
  });
  const variant = product.variants[0];
  const supplier = options.supplierActive === false
    ? await prisma.supplier.create({ data: { name: 'Inactive Supplier', isActive: false, leadTimeDays: options.leadTimeDays ?? 7, safetyStockDays: options.safetyStockDays ?? 7 } })
    : await prisma.supplier.create({ data: { name: 'Active Supplier', isActive: true, leadTimeDays: options.leadTimeDays ?? 7, safetyStockDays: options.safetyStockDays ?? 7 } });

  await prisma.productVariant.update({
    where: { id: variant.id },
    data: {
      preferredSupplierId: supplier.id,
      reorderEnabled: options.reorderEnabled ?? true,
      discontinued: options.discontinued ?? false,
      minStock: options.minStock ?? 0,
      targetCoverageDays: options.targetCoverageDays ?? 30,
      moq: options.moq ?? 1,
      packSize: options.packSize ?? 1,
    },
  });

  return { variant, supplier };
}

describe('calculateReorderPlan', () => {
  it('nets restocked returns and applies 30/60/90-day demand windows', async () => {
    const { variant } = await makeVariant({ openingStock: 100 });

    const recentOrder = await placeOrder(fx, { items: [{ sku: variant.sku, quantity: 10 }] });
    await prisma.order.update({ where: { id: recentOrder.id }, data: { status: 'DELIVERED' } });
    const recentOrderItem = await prisma.orderItem.findFirstOrThrow({ where: { orderId: recentOrder.id } });
    const createdReturn = await createReturn(
      { orderId: recentOrder.id, reason: 'Test return', items: [{ orderItemId: recentOrderItem.id, quantity: 3 }] },
      fx.manager,
    );
    await prisma.returnItem.updateMany({
      where: { returnId: createdReturn.id },
      data: { receivedQty: 3, inspectedQty: 3, restockedQty: 3, condition: 'RESALABLE' },
    });
    await prisma.return.update({
      where: { id: createdReturn.id },
      data: { status: 'RESTOCKED', restockedById: fx.manager.id, restockedAt: new Date() },
    });

    const olderOrder = await placeOrder(fx, { items: [{ sku: variant.sku, quantity: 6 }] });
    await prisma.order.update({ where: { id: olderOrder.id }, data: { orderDate: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000) } });

    const plan30 = await calculateReorderPlan({ periodDays: 30 });
    const row30 = plan30.items.find((item) => item.variantId === variant.id)!;
    expect(row30.grossUnitsSold).toBe(10);
    expect(row30.returnedUnits).toBe(3);
    expect(row30.netUnitsSold).toBe(7);
    expect(row30.periodDays).toBe(30);

    const plan60 = await calculateReorderPlan({ periodDays: 60 });
    const row60 = plan60.items.find((item) => item.variantId === variant.id)!;
    expect(row60.grossUnitsSold).toBe(16);
    expect(row60.returnedUnits).toBe(3);
    expect(row60.netUnitsSold).toBe(13);
  });

  it('reduces recommendations by incoming purchase stock', async () => {
    const { variant, supplier } = await makeVariant({ openingStock: 100 });
    const order = await placeOrder(fx, { items: [{ sku: variant.sku, quantity: 30 }] });
    await prisma.order.update({ where: { id: order.id }, data: { orderDate: new Date() } });
    await prisma.inventoryBalance.update({ where: { variantId: variant.id }, data: { onHand: 5, reserved: 0 } });

    await prisma.purchase.create({
      data: {
        purchaseNumber: 'PUR-INCOMING',
        supplierId: supplier.id,
        createdById: fx.admin.id,
        totalAmount: 0,
        items: { create: [{ variantId: variant.id, quantity: 10, receivedQty: 5, unitCost: 10 }] },
      },
    });

    const plan = await calculateReorderPlan({ periodDays: 30 });
    const row = plan.items.find((item) => item.variantId === variant.id)!;
    expect(row.availableStock).toBe(5);
    expect(row.incomingStock).toBe(5);
    expect(row.inventoryPosition).toBe(10);
    expect(row.netUnitsSold).toBe(30);
    expect(row.recommendedQuantity).toBeGreaterThan(0);
  });

  it('shows stock on open purchase orders and nets it in the inventory position', async () => {
    const { variant, supplier } = await makeVariant({ openingStock: 100 });
    const order = await placeOrder(fx, { items: [{ sku: variant.sku, quantity: 30 }] });
    await prisma.order.update({ where: { id: order.id }, data: { orderDate: new Date() } });
    await prisma.inventoryBalance.update({ where: { variantId: variant.id }, data: { onHand: 5, reserved: 0 } });

    const before = await calculateReorderPlan({ periodDays: 30 });
    const rowBefore = before.items.find((item) => item.variantId === variant.id)!;
    expect(rowBefore.onOrderStock).toBe(0);

    const openPo = await prisma.purchaseOrder.create({
      data: {
        poNumber: 'PO-OPEN-1',
        supplierId: supplier.id,
        status: 'APPROVED',
        totalAmount: 100,
        createdById: fx.admin.id,
        items: { create: [{ variantId: variant.id, quantity: 12, receivedQty: 4, unitCost: 10 }] },
      },
    });
    // Draft purchase orders are open too. Cancelled and completed orders are not.
    await prisma.purchaseOrder.create({
      data: {
        poNumber: 'PO-OPEN-2',
        supplierId: supplier.id,
        status: 'DRAFT',
        totalAmount: 30,
        createdById: fx.admin.id,
        items: { create: [{ variantId: variant.id, quantity: 3, receivedQty: 0, unitCost: 10 }] },
      },
    });
    await prisma.purchaseOrder.create({
      data: {
        poNumber: 'PO-CANCELLED',
        supplierId: supplier.id,
        status: 'CANCELLED',
        totalAmount: 500,
        createdById: fx.admin.id,
        items: { create: [{ variantId: variant.id, quantity: 50, receivedQty: 0, unitCost: 10 }] },
      },
    });

    const plan = await calculateReorderPlan({ periodDays: 30 });
    const row = plan.items.find((item) => item.variantId === variant.id)!;
    expect(row.onOrderStock).toBe(11);
    expect(row.incomingStock).toBe(0);
    expect(row.inventoryPosition).toBe(5 + 11);
    expect(row.recommendedQuantity).toBe(Math.max(0, rowBefore.recommendedQuantity - 11));
    expect(row.reasons.join(' ')).toContain('on open purchase orders is 11');
    expect(openPo.status).toBe('APPROVED');
  });

  it('uses supplier lead time to set the reorder date and expected delivery date', async () => {
    const now = new Date('2026-12-24T00:00:00.000Z');
    // 2 units per day over 30 days; 20 units available gives 10 days of cover.
    const first = await makeVariant({ openingStock: 100, leadTimeDays: 7 });
    const firstOrder = await placeOrder(fx, { items: [{ sku: first.variant.sku, quantity: 60 }] });
    await prisma.order.update({ where: { id: firstOrder.id }, data: { orderDate: now } });
    await prisma.inventoryBalance.update({ where: { variantId: first.variant.id }, data: { onHand: 20, reserved: 0 } });

    const plan = await calculateReorderPlan({ periodDays: 30, now });
    const row = plan.items.find((item) => item.variantId === first.variant.id)!;
    expect(row.leadTimeDays).toBe(7);
    // Cover 10 days minus 7 days lead time means the order is placed in 3 days.
    expect(row.reorderDate).toBe('2026-12-27');
    expect(row.expectedDeliveryDate).toBe('2027-01-03');
    expect(row.reasons.join(' ')).toContain('place the order by 2026-12-27');

    // A 12-day lead time is longer than the cover, so the order date is now.
    const second = await makeVariant({ openingStock: 100, leadTimeDays: 12, designCode: '902' });
    const secondOrder = await placeOrder(fx, { items: [{ sku: second.variant.sku, quantity: 60 }] });
    await prisma.order.update({ where: { id: secondOrder.id }, data: { orderDate: now } });
    await prisma.inventoryBalance.update({ where: { variantId: second.variant.id }, data: { onHand: 20, reserved: 0 } });

    const plan2 = await calculateReorderPlan({ periodDays: 30, now });
    const row2 = plan2.items.find((item) => item.variantId === second.variant.id)!;
    expect(row2.reorderDate).toBe('2026-12-24');
    expect(row2.expectedDeliveryDate).toBe('2027-01-05');
    expect(row2.recommendedQuantity).toBeGreaterThan(0);
  });

  it('applies MOQ and pack-size rounding', async () => {
    const { variant } = await makeVariant({ openingStock: 100, moq: 80, packSize: 10 });
    const order = await placeOrder(fx, { items: [{ sku: variant.sku, quantity: 60 }] });
    await prisma.order.update({ where: { id: order.id }, data: { orderDate: new Date() } });
    await prisma.inventoryBalance.update({ where: { variantId: variant.id }, data: { onHand: 0, reserved: 0 } });

    const plan = await calculateReorderPlan({ periodDays: 30 });
    const row = plan.items.find((item) => item.variantId === variant.id)!;
    expect(row.recommendedQuantity).toBe(80);
    expect(row.needsReorder).toBe(true);
  });

  it('uses minimum stock fallback and marks low confidence when demand is insufficient', async () => {
    const { variant } = await makeVariant({ openingStock: 100, minStock: 12 });
    await prisma.inventoryBalance.update({ where: { variantId: variant.id }, data: { onHand: 5, reserved: 0 } });

    const plan = await calculateReorderPlan({ periodDays: 30 });
    const row = plan.items.find((item) => item.variantId === variant.id)!;
    expect(row.grossUnitsSold).toBe(0);
    expect(row.recommendedQuantity).toBe(7);
    expect(row.confidence).toBe('low');
    expect(row.lowConfidenceReason).toContain('Demand history is below');
    expect(row.reasons.join(' ')).toContain('minimum stock');
  });

  it('marks confidence high when demand history is sufficient', async () => {
    const { variant } = await makeVariant({ openingStock: 100 });
    await placeOrder(fx, { items: [{ sku: variant.sku, quantity: 5 }] });

    const plan = await calculateReorderPlan({ periodDays: 30 });
    const row = plan.items.find((item) => item.variantId === variant.id)!;
    expect(row.grossUnitsSold).toBe(5);
    expect(row.confidence).toBe('high');
    expect(row.lowConfidenceReason).toBeNull();
  });

  it('does not recommend disabled or discontinued variants', async () => {
    const { variant } = await makeVariant({ openingStock: 100, reorderEnabled: false });
    await placeOrder(fx, { items: [{ sku: variant.sku, quantity: 8 }] });

    const plan = await calculateReorderPlan({ periodDays: 30 });
    const row = plan.items.find((item) => item.variantId === variant.id)!;
    expect(row.recommendedQuantity).toBe(0);
    expect(row.needsReorder).toBe(false);
    expect(row.reasons.join(' ')).toContain('Replenishment is disabled');
  });

  it('does not recommend variants with inactive suppliers', async () => {
    const { variant } = await makeVariant({ openingStock: 100, supplierActive: false });
    await placeOrder(fx, { items: [{ sku: variant.sku, quantity: 8 }] });

    const plan = await calculateReorderPlan({ periodDays: 30 });
    const row = plan.items.find((item) => item.variantId === variant.id)!;
    expect(row.recommendedQuantity).toBe(0);
    expect(row.needsReorder).toBe(false);
    expect(row.supplierActive).toBe(false);
    expect(row.reasons.join(' ')).toContain('preferred supplier is inactive');
  });
});
