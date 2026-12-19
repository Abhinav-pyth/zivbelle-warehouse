import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { cancelOrder, dispatchOrder, packOrderItem, pickOrderItem, reserveOrder } from '@/lib/orders';
import { createTestProduct, expectApiError, getBalance, placeOrder, resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;
beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('TEST 2: duplicate orders and idempotency', () => {
  it('rejects duplicate marketplace order IDs, duplicate idempotency keys and missing external IDs', async () => {
    const { variants } = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }] });
    const sku = variants[0].sku;

    const first = await placeOrder(fx, { channelCode: 'AMAZON', externalOrderId: 'AMZ-1001', idempotencyKey: 'idem-1', items: [{ sku, quantity: 1 }] });
    expect(first.orderNumber).toMatch(/^ZB-ORD-/);

    await expectApiError(() => placeOrder(fx, { channelCode: 'AMAZON', externalOrderId: 'AMZ-1001', items: [{ sku, quantity: 1 }] }), 'DUPLICATE_ORDER', 409);
    await expectApiError(() => placeOrder(fx, { channelCode: 'AMAZON', externalOrderId: 'AMZ-1002', idempotencyKey: 'idem-1', items: [{ sku, quantity: 1 }] }), 'DUPLICATE_ORDER', 409);
    await expectApiError(() => placeOrder(fx, { channelCode: 'AMAZON', externalOrderId: null, items: [{ sku, quantity: 1 }] }), 'EXTERNAL_ID_REQUIRED', 422);
    expect(await prisma.order.count()).toBe(1);

    // The same external ID on a different channel is a different order.
    const otherChannel = await placeOrder(fx, { channelCode: 'WEBSITE', externalOrderId: 'AMZ-1001', items: [{ sku, quantity: 1 }] });
    expect(otherChannel.id).not.toBe(first.id);
    expect(await prisma.order.count()).toBe(2);
  });
});

describe('TEST 3 & 4: reserve, oversell protection and concurrency', () => {
  it('reserves stock, blocks overselling and rolls back multi-item reservations on shortage', async () => {
    const { variants } = await createTestProduct(fx, {
      designCode: '101',
      variants: [
        { colour: 'Black', size: 'UK 5', openingStock: 5 },
        { colour: 'Beige', size: 'UK 6', openingStock: 1 },
      ],
    });
    const v1 = variants.find((v) => v.sku === 'ZB-FL-101-BLK-05')!;
    const v2 = variants.find((v) => v.sku === 'ZB-FL-101-BEG-06')!;

    const orderA = await placeOrder(fx, { items: [{ sku: v1.sku, quantity: 3 }] });
    const orderB = await placeOrder(fx, { items: [{ sku: v1.sku, quantity: 3 }] });

    const reserved = await reserveOrder(orderA.id, fx.manager);
    expect(reserved.status).toBe('CONFIRMED');
    let b1 = await getBalance(v1.id);
    expect(b1.onHand).toBe(5);
    expect(b1.reserved).toBe(3);
    expect(b1.onHand - b1.reserved).toBe(2);
    const moves = await prisma.inventoryMovement.findMany({ where: { variantId: v1.id, type: 'RESERVATION' } });
    expect(moves).toHaveLength(1);
    expect(moves[0].reservedDelta).toBe(3);
    expect(moves[0].onHandDelta).toBe(0);

    // Second order asks for 3 but only 2 are available.
    await expectApiError(() => reserveOrder(orderB.id, fx.manager), 'INSUFFICIENT_STOCK', 409);
    b1 = await getBalance(v1.id);
    expect(b1.reserved).toBe(3);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: orderB.id } })).status).toBe('NEW');
    expect(await prisma.inventoryMovement.count({ where: { variantId: v1.id, type: 'RESERVATION' } })).toBe(1);

    // All-or-nothing across lines: v1 has enough for 2, v2 has only 1 for a request of 2.
    const orderC = await placeOrder(fx, { items: [{ sku: v1.sku, quantity: 2 }, { sku: v2.sku, quantity: 2 }] });
    await expectApiError(() => reserveOrder(orderC.id, fx.manager), 'INSUFFICIENT_STOCK', 409);
    expect((await getBalance(v1.id)).reserved).toBe(3);
    expect((await getBalance(v2.id)).reserved).toBe(0);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: orderC.id } })).status).toBe('NEW');
    expect(await prisma.inventoryMovement.count({ where: { variantId: v1.id, type: 'RESERVATION' } })).toBe(1);

    // Reserving an already confirmed order is rejected.
    await expectApiError(() => reserveOrder(orderA.id, fx.manager), 'INVALID_ORDER_STATUS', 409);
  });

  it('prevents two concurrent reservations from overselling the last unit', async () => {
    const { variants } = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 1 }] });
    const sku = variants[0].sku;
    const order1 = await placeOrder(fx, { items: [{ sku, quantity: 1 }] });
    const order2 = await placeOrder(fx, { items: [{ sku, quantity: 1 }] });

    const results = await Promise.allSettled([reserveOrder(order1.id, fx.manager), reserveOrder(order2.id, fx.manager)]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0].reason as { code?: string }).code).toBe('INSUFFICIENT_STOCK');

    const balance = await getBalance(variants[0].id);
    expect(balance.onHand).toBe(1);
    expect(balance.reserved).toBe(1);
    expect(await prisma.inventoryMovement.count({ where: { variantId: variants[0].id, type: 'RESERVATION' } })).toBe(1);
    const orders = await prisma.order.findMany({ orderBy: { createdAt: 'asc' } });
    expect(orders.map((o) => o.status).sort()).toEqual(['CONFIRMED', 'NEW']);
  });

  it('releases reserved stock when a confirmed order is cancelled', async () => {
    const { variants } = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 4 }] });
    const sku = variants[0].sku;
    const order = await placeOrder(fx, { items: [{ sku, quantity: 2 }] });
    await reserveOrder(order.id, fx.manager);
    expect((await getBalance(variants[0].id)).reserved).toBe(2);

    const cancelled = await cancelOrder(order.id, fx.manager, 'Customer cancelled');
    expect(cancelled.status).toBe('CANCELLED');
    const balance = await getBalance(variants[0].id);
    expect(balance.onHand).toBe(4);
    expect(balance.reserved).toBe(0);
    const release = await prisma.inventoryMovement.findFirstOrThrow({ where: { variantId: variants[0].id, type: 'RELEASE' } });
    expect(release.reservedDelta).toBe(-2);
    await expectApiError(() => cancelOrder(order.id, fx.manager), 'INVALID_ORDER_STATUS', 409);
  });
});

describe('TEST 5: picking, packing and dispatch verification', () => {
  it('rejects wrong SKU scans, enforces step order and reduces stock on dispatch', async () => {
    const product1 = await createTestProduct(fx, { designCode: '101', category: 'Flats', variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }] });
    const product2 = await createTestProduct(fx, { designCode: '201', category: 'Sneakers', variants: [{ colour: 'White', size: 'UK 6', openingStock: 2 }] });
    const sku = product1.variants[0].sku;
    const wrongSku = product2.variants[0].sku;
    const order = await placeOrder(fx, { items: [{ sku, quantity: 2 }] });

    // Packing before reservation/picking is rejected.
    await expectApiError(() => packOrderItem(order.id, sku, fx.staff, 1), 'INVALID_ORDER_STATUS', 409);
    await expectApiError(() => pickOrderItem(order.id, sku, fx.staff, 1), 'INVALID_ORDER_STATUS', 409);

    await reserveOrder(order.id, fx.manager);
    await expectApiError(() => pickOrderItem(order.id, wrongSku, fx.staff, 1), 'WRONG_SKU', 400);
    const fresh = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true } });
    expect(fresh.status).toBe('CONFIRMED');
    expect(fresh.items[0].pickedQty).toBe(0);

    const p1 = await pickOrderItem(order.id, sku, fx.staff, 1);
    expect(p1.status).toBe('PICKING');
    // Packing is still not allowed until all units are picked.
    await expectApiError(() => packOrderItem(order.id, sku, fx.staff, 1), 'INVALID_ORDER_STATUS', 409);
    const p2 = await pickOrderItem(order.id, sku, fx.staff, 1);
    expect(p2.status).toBe('PICKED');
    await expectApiError(() => pickOrderItem(order.id, sku, fx.staff, 1), 'INVALID_ORDER_STATUS', 409);

    const k1 = await packOrderItem(order.id, sku, fx.staff, 1);
    expect(k1.status).toBe('PACKING');
    await expectApiError(() => packOrderItem(order.id, wrongSku, fx.staff, 1), 'WRONG_SKU', 400);
    const k2 = await packOrderItem(order.id, sku, fx.staff, 1);
    expect(k2.status).toBe('PACKED');
    await expectApiError(() => packOrderItem(order.id, sku, fx.staff, 1), 'INVALID_ORDER_STATUS', 409);

    // Stock is still only reserved before dispatch.
    expect((await getBalance(product1.variants[0].id)).onHand).toBe(5);
    expect((await getBalance(product1.variants[0].id)).reserved).toBe(2);

    // AWB must come from the user/courier; the application never invents one.
    await expectApiError(() => dispatchOrder(order.id, { courier: 'Delhivery', awbNumber: '' }, fx.manager), 'AWB_REQUIRED', 422);
    await expectApiError(() => dispatchOrder(order.id, { courier: 'D', awbNumber: 'AWB-1' }, fx.manager), 'COURIER_REQUIRED', 422);

    const shipped = await dispatchOrder(order.id, { courier: 'Delhivery', awbNumber: 'AWB-REAL-123456' }, fx.manager);
    expect(shipped.status).toBe('SHIPPED');
    expect(shipped.courier).toBe('Delhivery');
    expect(shipped.awbNumber).toBe('AWB-REAL-123456');
    const balance = await getBalance(product1.variants[0].id);
    expect(balance.onHand).toBe(3);
    expect(balance.reserved).toBe(0);
    expect(balance.totalSold).toBe(2);
    const sale = await prisma.inventoryMovement.findFirstOrThrow({ where: { variantId: product1.variants[0].id, type: 'SALE' } });
    expect(sale.onHandDelta).toBe(-2);
    expect(sale.reservedDelta).toBe(-2);
    expect(sale.balanceOnHand).toBe(3);
    expect(sale.balanceReserved).toBe(0);
    const shipment = await prisma.shipment.findFirstOrThrow({ where: { orderId: order.id } });
    expect(shipment.courier).toBe('Delhivery');
    expect(shipment.awbNumber).toBe('AWB-REAL-123456');
    await expectApiError(() => dispatchOrder(order.id, { courier: 'Delhivery', awbNumber: 'AWB-REAL-123457' }, fx.manager), 'INVALID_ORDER_STATUS', 409);
  });
});
