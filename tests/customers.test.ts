import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { can } from '@/lib/permissions';
import { getDashboardData, parseDateRange } from '@/lib/dashboard';
import {
  createFollowUp,
  deleteFollowUp,
  dueDateInputValue,
  getCustomer360,
  getDueFollowUps,
  listCustomers,
  updateCustomerNotes,
  updateFollowUp,
} from '@/lib/customers';
import { createReturn } from '@/lib/commerce';
import { dispatchOrder, packOrderItem, pickOrderItem, reserveOrder } from '@/lib/orders';
import { createTestProduct, expectApiError, placeOrder, resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('Customer 360', () => {
  it('shows orders, returns, total spent (cancelled orders excluded) and notes', async () => {
    const product = await createTestProduct(fx, { designCode: '950', variants: [{ colour: 'Black', size: 'UK 5', openingStock: 10 }] });
    const sku = product.variants[0].sku;

    const o1 = await placeOrder(fx, { items: [{ sku, quantity: 2 }] });
    await reserveOrder(o1.id, fx.manager);
    await pickOrderItem(o1.id, sku, fx.staff, 2);
    await packOrderItem(o1.id, sku, fx.staff, 2);
    const shipped = await dispatchOrder(o1.id, { courier: 'Delhivery', awbNumber: 'AWB-CUST-1' }, fx.manager);
    const ret = await createReturn({ orderId: o1.id, reason: 'Size too small', items: [{ orderItemId: shipped.items[0].id, quantity: 1 }] }, fx.manager);

    const o2 = await placeOrder(fx, { items: [{ sku, quantity: 1 }] });
    await prisma.order.update({ where: { id: o2.id }, data: { customerId: o1.customerId, status: 'CANCELLED' } });

    const detail = await getCustomer360(o1.customerId);
    expect(detail).not.toBeNull();
    expect(detail!.orders).toHaveLength(2);
    expect(detail!.summary.orderCount).toBe(2);
    expect(detail!.summary.activeOrderCount).toBe(1);
    expect(detail!.summary.totalSpent).toBeCloseTo(Number(o1.totalAmount), 2);
    expect(detail!.returns).toHaveLength(1);
    expect(detail!.returns[0].returnNumber).toBe(ret.returnNumber);
    expect(detail!.returns[0].orderNumber).toBe(o1.orderNumber);

    await updateCustomerNotes(o1.customerId, '  Prefers UK 6 next time.  ');
    const withNotes = await getCustomer360(o1.customerId);
    expect(withNotes!.customer.notes).toBe('Prefers UK 6 next time.');

    const list = await listCustomers(product.variants[0].sku);
    expect(list.items).toHaveLength(0);
    const byPhone = await listCustomers(o1.customer.phone);
    const row = byPhone.items.find((c) => c.id === o1.customerId);
    expect(row).toBeDefined();
    expect(row!.orderCount).toBe(2);
    expect(row!.totalSpent).toBeCloseTo(Number(o1.totalAmount), 2);

    expect(await getCustomer360('missing-id')).toBeNull();
  });
});

describe('follow-up tasks', () => {
  it('shows due-today and overdue tasks on the dashboard, then clears them when done', async () => {
    const order = await placeOrder(fx, { items: [{ sku: (await createTestProduct(fx, { designCode: '951' })).variants[0].sku, quantity: 1 }] });
    const customerId = order.customerId;
    const today = dueDateInputValue(new Date());
    const future = dueDateInputValue(new Date(Date.now() + 5 * 24 * 60 * 60 * 1000));

    const due = await createFollowUp({ customerId, title: 'Confirm delivery address', dueDate: today, createdById: fx.manager.id });
    await createFollowUp({ customerId, title: 'Ask about next order', dueDate: future, createdById: fx.manager.id });

    const dashboard = await getDashboardData(parseDateRange());
    expect(dashboard.metrics.followUpsDueToday).toBe(1);
    expect(dashboard.followUpsDueToday).toHaveLength(1);
    expect(dashboard.followUpsDueToday[0].id).toBe(due.id);
    expect(dashboard.followUpsDueToday[0].customerId).toBe(customerId);
    expect(dashboard.followUpsDueToday[0].overdue).toBe(false);

    const dueOnly = await getDueFollowUps();
    expect(dueOnly.count).toBe(1);

    const done = await updateFollowUp(due.id, { status: 'DONE' });
    expect(done.status).toBe('DONE');
    expect(done.completedAt).not.toBeNull();

    const afterDone = await getDashboardData(parseDateRange());
    expect(afterDone.metrics.followUpsDueToday).toBe(0);
    expect(afterDone.followUpsDueToday).toHaveLength(0);

    const detail = await getCustomer360(customerId);
    expect(detail!.followUps).toHaveLength(2);
    expect(detail!.followUps.find((f) => f.id === due.id)!.status).toBe('DONE');

    await deleteFollowUp(due.id);
    expect((await getCustomer360(customerId))!.followUps).toHaveLength(1);
  });

  it('rejects a bad due date', async () => {
    const order = await placeOrder(fx, { items: [{ sku: (await createTestProduct(fx, { designCode: '952' })).variants[0].sku, quantity: 1 }] });
    await expectApiError(
      () => createFollowUp({ customerId: order.customerId, title: 'Bad date', dueDate: '19-12-2026' }),
      'INVALID_DUE_DATE',
      422,
    );
  });

  it('grants customer access by role', () => {
    expect(can('WAREHOUSE_STAFF', 'customers.read')).toBe(true);
    expect(can('WAREHOUSE_STAFF', 'customers.write')).toBe(false);
    expect(can('WAREHOUSE_MANAGER', 'customers.write')).toBe(true);
    expect(can('ACCOUNTANT', 'customers.read')).toBe(true);
    expect(can('ACCOUNTANT', 'customers.write')).toBe(false);
  });
});
