import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { createReturn, createStockCount, receiveReturnScan, scanStockCount } from '@/lib/commerce';
import { dispatchOrder, packOrderItem, pickOrderItem, reserveOrder } from '@/lib/orders';
import { createTestProduct, getBalance, placeOrder, resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;
beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('scan idempotency: same key sent twice', () => {
  it('pick scan with the same key picks once and does not change stock', async () => {
    const { variants } = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }] });
    const v = variants[0];
    const order = await placeOrder(fx, { items: [{ sku: v.sku, quantity: 2 }] });
    await reserveOrder(order.id, fx.manager);
    const before = await getBalance(v.id);
    const movesBefore = await prisma.inventoryMovement.count({ where: { variantId: v.id } });

    const first = await pickOrderItem(order.id, v.sku, fx.staff, 1, 'pick-key-1');
    expect(first.status).toBe('PICKING');
    expect(first.items[0].pickedQty).toBe(1);

    // Network retry: the same key must return the current order without picking again.
    const second = await pickOrderItem(order.id, v.sku, fx.staff, 1, 'pick-key-1');
    expect(second.status).toBe('PICKING');
    expect(second.items[0].pickedQty).toBe(1);

    const stored = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true } });
    expect(stored.status).toBe('PICKING');
    expect(stored.items).toHaveLength(1);
    expect(stored.items[0].pickedQty).toBe(1);

    const after = await getBalance(v.id);
    expect(after.onHand).toBe(before.onHand);
    expect(after.reserved).toBe(before.reserved);
    expect(await prisma.inventoryMovement.count({ where: { variantId: v.id } })).toBe(movesBefore);
    expect(await prisma.scanIdempotency.count({ where: { scope: 'pick' } })).toBe(1);
  });

  it('pack scan with the same key packs once and does not change stock', async () => {
    const { variants } = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }] });
    const v = variants[0];
    const order = await placeOrder(fx, { items: [{ sku: v.sku, quantity: 2 }] });
    await reserveOrder(order.id, fx.manager);
    await pickOrderItem(order.id, v.sku, fx.staff, 2);
    const before = await getBalance(v.id);

    const first = await packOrderItem(order.id, v.sku, fx.staff, 1, 'pack-key-1');
    expect(first.status).toBe('PACKING');
    expect(first.items[0].packedQty).toBe(1);

    const second = await packOrderItem(order.id, v.sku, fx.staff, 1, 'pack-key-1');
    expect(second.status).toBe('PACKING');
    expect(second.items[0].packedQty).toBe(1);

    const stored = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true } });
    expect(stored.status).toBe('PACKING');
    expect(stored.items).toHaveLength(1);
    expect(stored.items[0].packedQty).toBe(1);

    const after = await getBalance(v.id);
    expect(after.onHand).toBe(before.onHand);
    expect(after.reserved).toBe(before.reserved);
    expect(await prisma.scanIdempotency.count({ where: { scope: 'pack' } })).toBe(1);
  });

  it('stock-count scan with the same key counts once and creates no duplicate item', async () => {
    const { variants } = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 10 }] });
    const v = variants[0];
    const count = await createStockCount({ notes: 'Idempotency count' }, fx.staff);
    const itemsBefore = await prisma.stockCountItem.count({ where: { stockCountId: count.id } });

    const first = await scanStockCount(count.id, v.sku, fx.staff, 1, 'count-key-1');
    expect(first.item.countedQty).toBe(1);
    expect(first.item.scannedCount).toBe(1);

    const second = await scanStockCount(count.id, v.sku, fx.staff, 1, 'count-key-1');
    expect(second.duplicate).toBe(true);
    expect(second.item.countedQty).toBe(1);
    expect(second.item.scannedCount).toBe(1);

    const stored = await prisma.stockCountItem.findFirstOrThrow({ where: { stockCountId: count.id, variantId: v.id } });
    expect(stored.countedQty).toBe(1);
    expect(stored.scannedCount).toBe(1);
    expect(await prisma.stockCountItem.count({ where: { stockCountId: count.id } })).toBe(itemsBefore);
    expect(await prisma.scanIdempotency.count({ where: { scope: 'stock_count' } })).toBe(1);
    // Counting alone never changes stock.
    expect((await getBalance(v.id)).onHand).toBe(10);
  });

  it('return receive scan with the same key receives once and does not restore stock', async () => {
    const { variants } = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }] });
    const v = variants[0];
    const order = await placeOrder(fx, { items: [{ sku: v.sku, quantity: 2 }] });
    await reserveOrder(order.id, fx.manager);
    await pickOrderItem(order.id, v.sku, fx.staff, 2);
    await packOrderItem(order.id, v.sku, fx.staff, 2);
    const shipped = await dispatchOrder(order.id, { courier: 'Delhivery', awbNumber: 'AWB-IDEM-0001' }, fx.manager);
    const shippedBalance = await getBalance(v.id);
    expect(shippedBalance.onHand).toBe(3);

    const ret = await createReturn(
      { orderId: shipped.id, reason: 'Size too small', items: [{ orderItemId: shipped.items[0].id, quantity: 2 }] },
      fx.manager,
    );
    const before = await prisma.returnItem.findFirstOrThrow({ where: { returnId: ret.id } });

    const first = await receiveReturnScan(ret.id, v.sku, fx.staff, 1, 'return-key-1');
    expect(first.status).toBe('REQUESTED');
    expect(first.items[0].receivedQty).toBe(1);

    const second = await receiveReturnScan(ret.id, v.sku, fx.staff, 1, 'return-key-1');
    expect(second.status).toBe('REQUESTED');
    expect(second.items[0].receivedQty).toBe(1);

    // Same key again after the last unit is received also returns the same result.
    const third = await receiveReturnScan(ret.id, v.sku, fx.staff, 1, 'return-key-2');
    expect(third.status).toBe('RECEIVED');
    expect(third.items[0].receivedQty).toBe(2);
    const fourth = await receiveReturnScan(ret.id, v.sku, fx.staff, 1, 'return-key-2');
    expect(fourth.status).toBe('RECEIVED');
    expect(fourth.items[0].receivedQty).toBe(2);

    const stored = await prisma.returnItem.findFirstOrThrow({ where: { returnId: ret.id } });
    expect(stored.receivedQty).toBe(2);
    expect(await prisma.returnItem.count({ where: { returnId: ret.id } })).toBe(1);
    expect((await prisma.return.findUniqueOrThrow({ where: { id: ret.id } })).status).toBe('RECEIVED');
    expect(await prisma.scanIdempotency.count({ where: { scope: 'return_receive' } })).toBe(2);
    // Receiving never changes stock; restocking happens only after inspection and approval.
    const after = await getBalance(v.id);
    expect(after.onHand).toBe(3);
    expect(after.reserved).toBe(0);
  });
});
