import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { createReturn } from '@/lib/commerce';
import { dispatchOrder, packOrderItem, pickOrderItem, reserveOrder } from '@/lib/orders';
import { buildReturnReason, isReturnReasonCode, returnReasonLabel } from '@/lib/returns';
import { createTestProduct, expectApiError, placeOrder, resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function shippedOrder() {
  const { variants } = await createTestProduct(fx, {
    variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }],
  });
  const order = await placeOrder(fx, { items: [{ sku: variants[0].sku, quantity: 1 }] });
  await reserveOrder(order.id, fx.manager);
  for (const item of order.items) await pickOrderItem(order.id, item.skuSnapshot, fx.staff, item.quantity);
  for (const item of order.items) await packOrderItem(order.id, item.skuSnapshot, fx.staff, item.quantity);
  return dispatchOrder(order.id, { courier: 'Delhivery', awbNumber: 'AWB-REASON-0001' }, fx.manager);
}

describe('structured return reasons', () => {
  it('reads reason labels and treats a missing code as not classified', () => {
    expect(isReturnReasonCode('SIZE_TOO_SMALL')).toBe(true);
    expect(isReturnReasonCode('NOT_A_CODE')).toBe(false);
    expect(returnReasonLabel('QUALITY_DEFECT')).toBe('Quality defect');
    expect(returnReasonLabel(null)).toBeNull();
    expect(buildReturnReason('SIZE_TOO_SMALL', '  Left shoe tight ')).toBe('Size too small: Left shoe tight');
    expect(buildReturnReason('OTHER', null)).toBe('Other');
  });

  it('stores the reason code and note on a new return', async () => {
    const shipped = await shippedOrder();
    const ret = await createReturn(
      { orderId: shipped.id, reasonCode: 'SIZE_TOO_SMALL', reasonNote: 'Left shoe tight', items: [{ orderItemId: shipped.items[0].id, quantity: 1 }] },
      fx.manager,
    );
    expect(ret.reasonCode).toBe('SIZE_TOO_SMALL');
    expect(ret.reasonNote).toBe('Left shoe tight');
    expect(ret.reason).toBe('Size too small: Left shoe tight');
  });

  it('keeps old callers that send only a free-text reason working', async () => {
    const shipped = await shippedOrder();
    const ret = await createReturn(
      { orderId: shipped.id, reason: 'Size too small', items: [{ orderItemId: shipped.items[0].id, quantity: 1 }] },
      fx.manager,
    );
    expect(ret.reason).toBe('Size too small');
    expect(ret.reasonCode).toBeNull();
    expect(ret.reasonNote).toBeNull();
    expect(returnReasonLabel(ret.reasonCode)).toBeNull();
  });

  it('rejects a return with no reason and a return with an invalid code', async () => {
    const shipped = await shippedOrder();
    const items = [{ orderItemId: shipped.items[0].id, quantity: 1 }];
    await expectApiError(() => createReturn({ orderId: shipped.id, items }, fx.manager), 'REASON_REQUIRED', 422);
    await expectApiError(() => createReturn({ orderId: shipped.id, reasonCode: 'NOT_A_CODE', items }, fx.manager), 'INVALID_REASON_CODE', 422);
  });
});
