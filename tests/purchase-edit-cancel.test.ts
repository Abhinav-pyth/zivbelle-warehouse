import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { POST as loginRoute } from '@/app/api/auth/login/route';
import { POST as createPurchaseRoute } from '@/app/api/purchases/route';
import { PATCH as updatePurchaseRoute } from '@/app/api/purchases/[id]/route';
import { POST as cancelPurchaseRoute } from '@/app/api/purchases/[id]/cancel/route';
import { POST as paymentRoute } from '@/app/api/purchases/[id]/payment/route';
import { applyMovement } from '@/lib/inventory';
import { resetRateLimits } from '@/lib/rate-limit';
import { resetDatabase, seedBase, type Fixture } from './helpers';

const cookieJar = vi.hoisted(() => new Map<string, string>());

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name)! } : undefined),
  }),
}));

const BASE = 'http://127.0.0.1';
const HEADERS = {
  'content-type': 'application/json',
  host: '127.0.0.1',
  origin: BASE,
  'x-forwarded-for': '203.0.113.31',
};

let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  await resetRateLimits();
  fx = await seedBase();
  cookieJar.clear();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function request(method: string, path: string, body?: unknown) {
  return new Request(`${BASE}${path}`, {
    method,
    headers: HEADERS,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function signIn(email = 'admin@test.local') {
  const response = await loginRoute(request('POST', '/api/auth/login', { email, password: 'Test@12345' }));
  expect(response.status).toBe(200);
  const header = response.headers.get('set-cookie') ?? '';
  const token = /ziv_session=([^;]+)/.exec(header)?.[1];
  expect(token).toBeTruthy();
  cookieJar.set('ziv_session', token!);
}

async function createVariants() {
  const product = await prisma.product.create({
    data: {
      productCode: 'TEST-PUR-EDIT',
      name: 'Edit Test Flats',
      designCode: '701',
      categoryId: fx.categories.Flats.id,
      costPrice: 300,
      sellingPrice: 799,
      mrp: 999,
      hsnCode: '6402',
      gstRate: 5,
      variants: {
        create: [
          { colourId: fx.colours.Black.id, sizeId: fx.sizes['UK 5'].id, sku: 'ZB-ED-701-BLK-05', barcodeValue: 'ZB-ED-701-BLK-05', costPrice: 300, sellingPrice: 799, mrp: 999 },
          { colourId: fx.colours.Beige.id, sizeId: fx.sizes['UK 6'].id, sku: 'ZB-ED-701-BEG-06', barcodeValue: 'ZB-ED-701-BEG-06', costPrice: 300, sellingPrice: 799, mrp: 999 },
          { colourId: fx.colours.White.id, sizeId: fx.sizes['UK 7'].id, sku: 'ZB-ED-701-WHT-07', barcodeValue: 'ZB-ED-701-WHT-07', costPrice: 300, sellingPrice: 799, mrp: 999 },
        ],
      },
    },
    include: { variants: { orderBy: { sku: 'asc' } } },
  });
  const [black, beige, white] = product.variants;
  return { product, black, beige, white };
}

function money(value: unknown) {
  return Number(value);
}

describe('purchase edit and cancel', () => {
  it('edits lines and breakdown, adjusts stock, recalculates costs, and syncs linked expenses', async () => {
    await signIn();
    const { black, beige, white } = await createVariants();
    const supplier = await prisma.supplier.create({ data: { name: 'Edit Supplier' } });
    const bank = await prisma.bankAccount.create({ data: { accountHolder: 'Test Co', bankName: 'HDFC', accountNumber: '123456', ifsc: 'HDFC0000001' } });

    const created = await createPurchaseRoute(request('POST', '/api/purchases', {
      supplierId: supplier.id,
      purchaseDate: '2026-12-20',
      items: [
        { variantId: black.id, quantity: 2, unitCost: 100 },
        { variantId: beige.id, quantity: 3, unitCost: 50 },
      ],
      recordExpense: true,
      bankAccountId: bank.id,
      transportCost: 10,
      boxCost: 5,
    }));
    expect(created.status).toBe(201);
    const purchaseId = ((await created.json()) as { purchase: { id: string } }).purchase.id;
    const before = await prisma.expense.findMany({ where: { OR: [{ purchaseId }, { extraPurchaseId: purchaseId }] } });
    expect(before.reduce((s, e) => s + money(e.amount), 0)).toBe(365);
    expect(before.filter((e) => e.extraPurchaseId === purchaseId)).toHaveLength(2);

    // New lines: black 1 x 120 and white 2 x 40. Beige is removed. Transport becomes 20, packaging removed.
    const updated = await updatePurchaseRoute(
      request('PATCH', `/api/purchases/${purchaseId}`, {
        supplierId: supplier.id,
        invoiceNumber: 'INV-9',
        purchaseDate: '2026-12-22',
        notes: 'Corrected entry',
        items: [
          { sku: black.sku, quantity: 1, unitCost: 120 },
          { sku: white.sku, quantity: 2, unitCost: 40 },
        ],
        transportCost: 20,
        boxCost: 0,
      }),
      { params: Promise.resolve({ id: purchaseId }) },
    );
    expect(updated.status).toBe(200);

    const purchase = await prisma.purchase.findUniqueOrThrow({ where: { id: purchaseId }, include: { items: true } });
    expect(money(purchase.totalAmount)).toBe(200);
    expect(purchase.invoiceNumber).toBe('INV-9');
    expect(purchase.notes).toBe('Corrected entry');
    expect(purchase.purchaseDate.toISOString()).toContain('2026-12-22');
    expect(purchase.cancelledAt).toBeNull();
    expect(purchase.items).toHaveLength(2);
    const blackLine = purchase.items.find((i) => i.variantId === black.id)!;
    const whiteLine = purchase.items.find((i) => i.variantId === white.id)!;
    // Extra 20 is split over 3 units: 6.666...
    expect(money(blackLine.landedUnitCost)).toBe(126.67);
    expect(money(whiteLine.landedUnitCost)).toBe(46.67);
    expect(purchase.items.find((i) => i.variantId === beige.id)).toBeUndefined();

    const [bBlack, bBeige, bWhite] = await Promise.all([
      prisma.inventoryBalance.findUniqueOrThrow({ where: { variantId: black.id } }),
      prisma.inventoryBalance.findUniqueOrThrow({ where: { variantId: beige.id } }),
      prisma.inventoryBalance.findUniqueOrThrow({ where: { variantId: white.id } }),
    ]);
    expect([bBlack.onHand, bBeige.onHand, bWhite.onHand]).toEqual([1, 0, 2]);
    expect([bBlack.totalReceived, bBeige.totalReceived, bWhite.totalReceived]).toEqual([1, 0, 2]);

    const adjustments = await prisma.inventoryMovement.findMany({ where: { type: 'PURCHASE_ADJUSTMENT' }, orderBy: { onHandDelta: 'asc' } });
    expect(adjustments.map((m) => [m.variantId, m.onHandDelta])).toEqual([
      [beige.id, -3],
      [black.id, -1],
      [white.id, 2],
    ]);

    const [vBlack, vBeige, vWhite] = await Promise.all([
      prisma.productVariant.findUniqueOrThrow({ where: { id: black.id } }),
      prisma.productVariant.findUniqueOrThrow({ where: { id: beige.id } }),
      prisma.productVariant.findUniqueOrThrow({ where: { id: white.id } }),
    ]);
    expect(money(vBlack.costPrice)).toBe(126.67);
    expect(money(vWhite.costPrice)).toBe(46.67);
    // Removed line falls back to the product actual cost (base 300, no breakdown).
    expect(money(vBeige.costPrice)).toBe(300);

    const expenses = await prisma.expense.findMany({ where: { OR: [{ purchaseId }, { extraPurchaseId: purchaseId }] }, orderBy: { category: 'asc' } });
    expect(expenses.map((e) => [e.category, money(e.amount)])).toEqual([['STOCK', 200], ['TRANSPORT', 20]]);
    const stock = expenses.find((e) => e.category === 'STOCK')!;
    expect(stock.purchaseId).toBe(purchaseId);
    expect(stock.extraPurchaseId).toBeNull();
    expect(stock.spentOn.toISOString()).toContain('2026-12-22');
    expect(stock.bankAccountId).toBe(bank.id);
    expect(stock.notes).toContain('INV-9');
    const transport = expenses.find((e) => e.category === 'TRANSPORT')!;
    expect(transport.extraPurchaseId).toBe(purchaseId);
    expect(transport.purchaseId).toBeNull();
    expect(transport.spentOn.toISOString()).toContain('2026-12-22');
    expect(transport.bankAccountId).toBe(bank.id);
    expect(transport.notes).toContain('INV-9');
    expect(await prisma.expense.count({ where: { category: 'PACKAGING' } })).toBe(0);
  });

  it('cancels a purchase, takes stock out, restores costs, removes linked expenses, and blocks later payments', async () => {
    await signIn();
    const { black, beige } = await createVariants();
    const supplier = await prisma.supplier.create({ data: { name: 'Cancel Supplier' } });
    const bank = await prisma.bankAccount.create({ data: { accountHolder: 'Test Co', bankName: 'HDFC', accountNumber: '123456', ifsc: 'HDFC0000001' } });

    const created = await createPurchaseRoute(request('POST', '/api/purchases', {
      supplierId: supplier.id,
      items: [
        { variantId: black.id, quantity: 2, unitCost: 100 },
        { variantId: beige.id, quantity: 1, unitCost: 80 },
      ],
      recordExpense: true,
      bankAccountId: bank.id,
      transportCost: 6,
      boxCost: 4,
    }));
    expect(created.status).toBe(201);
    const purchaseId = ((await created.json()) as { purchase: { id: string } }).purchase.id;
    // 10 extra over 3 units = 3.333... per unit.
    expect(money((await prisma.productVariant.findUniqueOrThrow({ where: { id: black.id } })).costPrice)).toBe(103.33);
    expect((await prisma.expense.count({ where: { OR: [{ purchaseId }, { extraPurchaseId: purchaseId }] } }))).toBe(3);

    const cancelled = await cancelPurchaseRoute(
      request('POST', `/api/purchases/${purchaseId}/cancel`, { reason: 'Wrong supplier entry' }),
      { params: Promise.resolve({ id: purchaseId }) },
    );
    expect(cancelled.status).toBe(200);

    const purchase = await prisma.purchase.findUniqueOrThrow({ where: { id: purchaseId } });
    expect(purchase.cancelledAt).not.toBeNull();
    expect(purchase.cancelReason).toBe('Wrong supplier entry');
    expect(purchase.cancelledById).toBe(fx.admin.id);

    const balances = await prisma.inventoryBalance.findMany({ where: { variantId: { in: [black.id, beige.id] } } });
    for (const balance of balances) {
      expect(balance.onHand).toBe(0);
      expect(balance.totalReceived).toBe(0);
    }
    const adjustments = await prisma.inventoryMovement.findMany({ where: { type: 'PURCHASE_ADJUSTMENT' }, orderBy: { onHandDelta: 'asc' } });
    expect(adjustments.map((m) => [m.variantId, m.onHandDelta])).toEqual([[black.id, -2], [beige.id, -1]]);
    // Original stock-in movements stay in the ledger.
    expect(await prisma.inventoryMovement.count({ where: { type: 'STOCK_IN' } })).toBe(2);

    expect(money((await prisma.productVariant.findUniqueOrThrow({ where: { id: black.id } })).costPrice)).toBe(300);
    expect(money((await prisma.productVariant.findUniqueOrThrow({ where: { id: beige.id } })).costPrice)).toBe(300);

    expect(await prisma.expense.count({ where: { OR: [{ purchaseId }, { extraPurchaseId: purchaseId }] } })).toBe(0);

    const payment = await paymentRoute(
      request('POST', `/api/purchases/${purchaseId}/payment`, { amount: 10 }),
      { params: Promise.resolve({ id: purchaseId }) },
    );
    expect(payment.status).toBe(409);

    const editCancelled = await updatePurchaseRoute(
      request('PATCH', `/api/purchases/${purchaseId}`, { notes: 'Try edit' }),
      { params: Promise.resolve({ id: purchaseId }) },
    );
    expect(editCancelled.status).toBe(409);

    const cancelAgain = await cancelPurchaseRoute(
      request('POST', `/api/purchases/${purchaseId}/cancel`, { reason: 'Again' }),
      { params: Promise.resolve({ id: purchaseId }) },
    );
    expect(cancelAgain.status).toBe(409);
  });

  it('blocks edit and cancel when the received stock is already used', async () => {
    await signIn();
    const { black } = await createVariants();
    const supplier = await prisma.supplier.create({ data: { name: 'Used Stock Supplier' } });
    const created = await createPurchaseRoute(request('POST', '/api/purchases', {
      supplierId: supplier.id,
      items: [{ variantId: black.id, quantity: 3, unitCost: 100 }],
    }));
    expect(created.status).toBe(201);
    const purchaseId = ((await created.json()) as { purchase: { id: string } }).purchase.id;

    await prisma.$transaction((tx) => applyMovement(tx, {
      variantId: black.id,
      type: 'STOCK_OUT',
      onHandDelta: -2,
      reason: 'Sold to a customer',
    }));

    const edit = await updatePurchaseRoute(
      request('PATCH', `/api/purchases/${purchaseId}`, {
        items: [{ variantId: black.id, quantity: 1, unitCost: 100 }],
      }),
      { params: Promise.resolve({ id: purchaseId }) },
    );
    expect(edit.status).toBe(409);

    const cancel = await cancelPurchaseRoute(
      request('POST', `/api/purchases/${purchaseId}/cancel`, { reason: 'Mistake' }),
      { params: Promise.resolve({ id: purchaseId }) },
    );
    expect(cancel.status).toBe(409);

    const purchase = await prisma.purchase.findUniqueOrThrow({ where: { id: purchaseId }, include: { items: true } });
    expect(purchase.cancelledAt).toBeNull();
    expect(purchase.items[0].quantity).toBe(3);
    expect((await prisma.inventoryBalance.findUniqueOrThrow({ where: { variantId: black.id } })).onHand).toBe(1);
  });

  it('keeps the latest active purchase cost on edit and restores it on cancel', async () => {
    await signIn();
    const { black } = await createVariants();
    const supplier = await prisma.supplier.create({ data: { name: 'Cost Order Supplier' } });

    const first = await createPurchaseRoute(request('POST', '/api/purchases', {
      supplierId: supplier.id,
      purchaseDate: '2026-12-10',
      items: [{ variantId: black.id, quantity: 2, unitCost: 100 }],
    }));
    expect(first.status).toBe(201);
    const firstId = ((await first.json()) as { purchase: { id: string } }).purchase.id;

    const second = await createPurchaseRoute(request('POST', '/api/purchases', {
      supplierId: supplier.id,
      purchaseDate: '2026-12-15',
      items: [{ variantId: black.id, quantity: 2, unitCost: 150 }],
    }));
    expect(second.status).toBe(201);
    const secondId = ((await second.json()) as { purchase: { id: string } }).purchase.id;

    // Editing the older purchase must not overwrite the newer purchase cost.
    const editFirst = await updatePurchaseRoute(
      request('PATCH', `/api/purchases/${firstId}`, { items: [{ variantId: black.id, quantity: 2, unitCost: 110 }] }),
      { params: Promise.resolve({ id: firstId }) },
    );
    expect(editFirst.status).toBe(200);
    expect(money((await prisma.productVariant.findUniqueOrThrow({ where: { id: black.id } })).costPrice)).toBe(150);

    // Cancelling the newer purchase restores the cost of the older active purchase.
    const cancelSecond = await cancelPurchaseRoute(
      request('POST', `/api/purchases/${secondId}/cancel`, { reason: 'Duplicate bill' }),
      { params: Promise.resolve({ id: secondId }) },
    );
    expect(cancelSecond.status).toBe(200);
    expect(money((await prisma.productVariant.findUniqueOrThrow({ where: { id: black.id } })).costPrice)).toBe(110);
    expect((await prisma.inventoryBalance.findUniqueOrThrow({ where: { variantId: black.id } })).onHand).toBe(2);
  });

  it('allows only users with inventory adjust permission to edit or cancel', async () => {
    await signIn();
    const { black } = await createVariants();
    const supplier = await prisma.supplier.create({ data: { name: 'Permission Supplier' } });
    const created = await createPurchaseRoute(request('POST', '/api/purchases', {
      supplierId: supplier.id,
      items: [{ variantId: black.id, quantity: 1, unitCost: 100 }],
      transportCost: 5,
    }));
    expect(created.status).toBe(201);
    const purchaseId = ((await created.json()) as { purchase: { id: string } }).purchase.id;

    await signIn('staff@test.local');
    const edit = await updatePurchaseRoute(
      request('PATCH', `/api/purchases/${purchaseId}`, { notes: 'Staff edit' }),
      { params: Promise.resolve({ id: purchaseId }) },
    );
    expect(edit.status).toBe(403);
    const cancel = await cancelPurchaseRoute(
      request('POST', `/api/purchases/${purchaseId}/cancel`, { reason: 'Staff cancel' }),
      { params: Promise.resolve({ id: purchaseId }) },
    );
    expect(cancel.status).toBe(403);

    const purchase = await prisma.purchase.findUniqueOrThrow({ where: { id: purchaseId } });
    expect(purchase.cancelledAt).toBeNull();
    expect(await prisma.expense.count({ where: { extraPurchaseId: purchaseId } })).toBe(1);
  });
});
