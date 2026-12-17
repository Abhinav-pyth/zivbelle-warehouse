import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import {
  createReturn,
  receiveReturnScan,
  inspectReturn,
  processReturn,
  createStockCount,
  setStockCountItem,
  submitStockCount,
  approveStockCount,
} from '@/lib/commerce';
import { dispatchOrder, packOrderItem, pickOrderItem, reserveOrder } from '@/lib/orders';
import { createTestProduct, expectApiError, getBalance, placeOrder, resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;
beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});
afterAll(async () => {
  await prisma.$disconnect();
});

async function shipOrder(items: { sku: string; quantity: number }[], awb: string) {
  const order = await placeOrder(fx, { items });
  await reserveOrder(order.id, fx.manager);
  for (const item of order.items) {
    await pickOrderItem(order.id, item.skuSnapshot, fx.staff, item.quantity);
  }
  for (const item of order.items) {
    await packOrderItem(order.id, item.skuSnapshot, fx.staff, item.quantity);
  }
  return dispatchOrder(order.id, { courier: 'Delhivery', awbNumber: awb }, fx.manager);
}

describe('TEST 6: return approval workflow and stock restoration', () => {
  it('restores only resalable items after inspection and approval, and blocks staff from approving', async () => {
    const { variants } = await createTestProduct(fx, {
      variants: [
        { colour: 'Black', size: 'UK 5', openingStock: 5 },
        { colour: 'Beige', size: 'UK 6', openingStock: 5 },
      ],
    });
    const v1 = variants.find((v) => v.sku === 'ZB-FL-101-BLK-05')!;
    const v2 = variants.find((v) => v.sku === 'ZB-FL-101-BEG-06')!;

    const shipped = await shipOrder([{ sku: v1.sku, quantity: 1 }, { sku: v2.sku, quantity: 1 }], 'AWB-RET-0001');
    expect((await getBalance(v1.id)).onHand).toBe(4);
    expect((await getBalance(v2.id)).onHand).toBe(4);

    const ret = await createReturn(
      { orderId: shipped.id, reason: 'Size too small', items: shipped.items.map((i) => ({ orderItemId: i.id, quantity: 1 })) },
      fx.manager,
    );
    expect(ret.status).toBe('REQUESTED');
    expect(ret.items).toHaveLength(2);
    const item1 = ret.items.find((i) => i.variantId === v1.id)!;
    const item2 = ret.items.find((i) => i.variantId === v2.id)!;

    // Wrong product scan is rejected and does not mark anything received.
    await expectApiError(() => receiveReturnScan(ret.id, 'ZB-SN-999-WHT-09', fx.staff, 1), 'WRONG_SKU', 400);
    // Cannot approve before items are received and inspected.
    await expectApiError(() => processReturn(ret.id, fx.manager), 'INVALID_RETURN_STATUS', 409);

    await receiveReturnScan(ret.id, v1.sku, fx.staff, 1);
    const partial = await prisma.return.findUniqueOrThrow({ where: { id: ret.id } });
    expect(partial.status).toBe('REQUESTED');
    // Inspection cannot start while one item is still not received.
    await expectApiError(
      () => inspectReturn(ret.id, { items: ret.items.map((i) => ({ itemId: i.id, condition: 'RESALABLE' })) }, fx.manager),
      'INVALID_RETURN_STATUS', 409,
    );
    await expectApiError(() => processReturn(ret.id, fx.manager), 'INVALID_RETURN_STATUS', 409);
    await receiveReturnScan(ret.id, v2.sku, fx.staff, 1);
    const received = await prisma.return.findUniqueOrThrow({ where: { id: ret.id }, include: { items: true } });
    expect(received.status).toBe('RECEIVED');
    expect(received.items.every((i) => i.receivedQty === 1)).toBe(true);
    // Receiving stock does not restore on-hand quantity.
    expect((await getBalance(v1.id)).onHand).toBe(4);

    await expectApiError(() => processReturn(ret.id, fx.manager), 'INVALID_RETURN_STATUS', 409);
    await expectApiError(
      () => inspectReturn(ret.id, { items: [{ itemId: item1.id, condition: 'RESALABLE' }] }, fx.manager),
      'INSPECTION_INCOMPLETE', 422,
    );

    const inspected = await inspectReturn(
      ret.id,
      { inspectionNotes: 'One pair worn, one pair unused.', items: [{ itemId: item1.id, condition: 'RESALABLE' }, { itemId: item2.id, condition: 'DAMAGED' }] },
      fx.manager,
    );
    expect(inspected.status).toBe('INSPECTED');
    const inspectedItem2 = inspected.items.find((i) => i.id === item2.id)!;
    expect(inspectedItem2.condition).toBe('DAMAGED');

    // Warehouse staff cannot approve restocking, even though they can receive returns.
    await expectApiError(() => processReturn(ret.id, fx.staff), 'FORBIDDEN', 403);
    expect((await getBalance(v1.id)).onHand).toBe(4);

    const finished = await processReturn(ret.id, fx.manager);
    expect(finished.status).toBe('RESTOCKED');
    expect(finished.items.find((i) => i.id === item1.id)?.restockedQty).toBe(1);
    expect(finished.items.find((i) => i.id === item2.id)?.restockedQty).toBe(0);
    expect(finished.restockedById).toBe(fx.manager.id);

    const b1 = await getBalance(v1.id);
    const b2 = await getBalance(v2.id);
    expect(b1.onHand).toBe(5);
    expect(b1.totalReturned).toBe(1);
    expect(b2.onHand).toBe(4);
    expect(b2.totalReturned).toBe(0);
    expect(await prisma.inventoryMovement.count({ where: { variantId: v1.id, type: 'RETURN' } })).toBe(1);
    expect(await prisma.inventoryMovement.count({ where: { variantId: v2.id, type: 'RETURN' } })).toBe(0);
    const returnMove = await prisma.inventoryMovement.findFirstOrThrow({ where: { variantId: v1.id, type: 'RETURN' } });
    expect(returnMove.onHandDelta).toBe(1);

    // Processing the same return twice is rejected.
    await expectApiError(() => processReturn(ret.id, fx.manager), 'INVALID_RETURN_STATUS', 409);
  });

  it('never restores stock for fully damaged or rejected returns', async () => {
    const { variants } = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }] });
    const v = variants[0];

    // Damaged return.
    const order1 = await shipOrder([{ sku: v.sku, quantity: 1 }], 'AWB-RET-0002');
    const damaged = await createReturn({ orderId: order1.id, reason: 'Sole torn', items: [{ orderItemId: order1.items[0].id, quantity: 1 }] }, fx.manager);
    await receiveReturnScan(damaged.id, v.sku, fx.staff, 1);
    await inspectReturn(damaged.id, { items: [{ itemId: damaged.items[0].id, condition: 'DAMAGED' }] }, fx.manager);
    const damagedResult = await processReturn(damaged.id, fx.manager);
    expect(damagedResult.status).toBe('DAMAGED');
    expect((await getBalance(v.id)).onHand).toBe(4);
    expect(await prisma.inventoryMovement.count({ where: { variantId: v.id, type: 'RETURN' } })).toBe(0);

    // Rejected return (for example a different item sent back).
    const order2 = await shipOrder([{ sku: v.sku, quantity: 1 }], 'AWB-RET-0003');
    const rejected = await createReturn({ orderId: order2.id, reason: 'Wrong item sent by customer', items: [{ orderItemId: order2.items[0].id, quantity: 1 }] }, fx.manager);
    await receiveReturnScan(rejected.id, v.sku, fx.staff, 1);
    await inspectReturn(rejected.id, { items: [{ itemId: rejected.items[0].id, condition: 'REJECTED' }] }, fx.manager);
    const rejectedResult = await processReturn(rejected.id, fx.manager);
    expect(rejectedResult.status).toBe('REJECTED');
    expect((await getBalance(v.id)).onHand).toBe(3);
    expect(await prisma.inventoryMovement.count({ where: { variantId: v.id, type: 'RETURN' } })).toBe(0);
  });

  it('blocks return requests for unshipped orders and return quantities above the sold quantity', async () => {
    const { variants } = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }] });
    const v = variants[0];
    const newOrder = await placeOrder(fx, { items: [{ sku: v.sku, quantity: 1 }] });
    await expectApiError(
      () => createReturn({ orderId: newOrder.id, reason: 'Changed mind', items: [{ orderItemId: newOrder.items[0].id, quantity: 1 }] }, fx.manager),
      'INVALID_ORDER_STATUS', 409,
    );

    const shipped = await shipOrder([{ sku: v.sku, quantity: 1 }], 'AWB-RET-0004');
    await createReturn({ orderId: shipped.id, reason: 'First request', items: [{ orderItemId: shipped.items[0].id, quantity: 1 }] }, fx.manager);
    await expectApiError(
      () => createReturn({ orderId: shipped.id, reason: 'Second request', items: [{ orderItemId: shipped.items[0].id, quantity: 1 }] }, fx.manager),
      'RETURN_QTY_EXCEEDED', 409,
    );
  });
});

describe('TEST 7: stock count approval and permissions', () => {
  it('applies count differences only after admin approval and blocks managers from approving', async () => {
    const { variants } = await createTestProduct(fx, {
      variants: [
        { colour: 'Black', size: 'UK 5', openingStock: 10 },
        { colour: 'Beige', size: 'UK 6', openingStock: 4 },
      ],
    });
    const v1 = variants.find((v) => v.sku === 'ZB-FL-101-BLK-05')!;
    const v2 = variants.find((v) => v.sku === 'ZB-FL-101-BEG-06')!;

    const count = await createStockCount({ notes: 'Monthly count' }, fx.staff);
    expect(count.status).toBe('DRAFT');
    expect(count.items).toHaveLength(2);
    expect(count.items.find((i) => i.variantId === v1.id)?.systemQty).toBe(10);

    // Submitting with uncounted SKUs is rejected.
    await setStockCountItem(count.id, v1.id, 8);
    await expectApiError(() => submitStockCount(count.id), 'COUNT_INCOMPLETE', 409);

    await setStockCountItem(count.id, v2.id, 4);
    const submitted = await submitStockCount(count.id);
    expect(submitted.status).toBe('SUBMITTED');
    // Stock is unchanged before approval.
    expect((await getBalance(v1.id)).onHand).toBe(10);

    await expectApiError(() => approveStockCount(count.id, fx.manager), 'FORBIDDEN', 403);
    expect((await getBalance(v1.id)).onHand).toBe(10);

    const approved = await approveStockCount(count.id, fx.admin);
    expect(approved.count.status).toBe('APPROVED');
    expect(approved.adjusted).toBe(1);
    expect(approved.count.approvedById).toBe(fx.admin.id);
    expect((await getBalance(v1.id)).onHand).toBe(8);
    expect((await getBalance(v2.id)).onHand).toBe(4);

    const moves = await prisma.inventoryMovement.findMany({ where: { variantId: v1.id, type: 'STOCK_COUNT_ADJUSTMENT' } });
    expect(moves).toHaveLength(1);
    expect(moves[0].onHandDelta).toBe(-2);
    expect(moves[0].balanceOnHand).toBe(8);
    expect(moves[0].reason).toContain(count.countNumber);
    expect(await prisma.inventoryMovement.count({ where: { variantId: v2.id, type: 'STOCK_COUNT_ADJUSTMENT' } })).toBe(0);

    await expectApiError(() => approveStockCount(count.id, fx.admin), 'INVALID_COUNT_STATUS', 409);
  });
});
