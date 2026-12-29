import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { POST as loginRoute } from '@/app/api/auth/login/route';
import { POST as createProductRoute } from '@/app/api/products/route';
import { PUT as updateProductRoute } from '@/app/api/products/[id]/route';
import { POST as createPurchaseRoute } from '@/app/api/purchases/route';
import { createVariant } from '@/lib/products';
import { landedCost } from '@/lib/cost-breakdown';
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
  'x-forwarded-for': '203.0.113.21',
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

async function signInAdmin() {
  const response = await loginRoute(request('POST', '/api/auth/login', { email: 'admin@test.local', password: 'Test@12345' }));
  expect(response.status).toBe(200);
  const header = response.headers.get('set-cookie') ?? '';
  const token = /ziv_session=([^;]+)/.exec(header)?.[1];
  expect(token).toBeTruthy();
  cookieJar.set('ziv_session', token!);
}

const productBase = {
  name: 'Cost Breakdown Flats',
  designCode: '501',
  categoryId: '',
  costPrice: 300,
  sellingPrice: 799,
  mrp: 999,
  hsnCode: '6402',
  gstRate: 5,
};

async function createProductThroughApi(overrides: Record<string, unknown> = {}) {
  const response = await createProductRoute(request('POST', '/api/products', {
    ...productBase,
    categoryId: fx.categories.Flats.id,
    variants: [{ colourId: fx.colours.Black.id, sizeId: fx.sizes['UK 5'].id }],
    ...overrides,
  }));
  const json = (await response.json()) as { product?: { id: string }; error?: { message?: string } };
  return { response, json };
}

describe('cost breakdown: product actual cost', () => {
  it('adds all nine cost parts to the base cost and copies the actual cost to every new variant', async () => {
    await signInAdmin();
    const { response, json } = await createProductThroughApi({
      costPrice: 300,
      transportCost: 12,
      transferCost: 3,
      boxCost: 5.5,
      polytheneCost: 1.25,
      paperCost: 0.75,
      barcodePrinterCost: 40,
      barcodeReaderCost: 25,
      barcodePaperCost: 2.5,
      otherCost: 10,
      variants: [
        { colourId: fx.colours.Black.id, sizeId: fx.sizes['UK 5'].id },
        { colourId: fx.colours.Beige.id, sizeId: fx.sizes['UK 6'].id },
      ],
    });
    expect(response.status).toBe(201);
    const product = await prisma.product.findUniqueOrThrow({ where: { id: json.product!.id } });
    expect(Number(product.costPrice)).toBe(300);
    expect(Number(product.transportCost)).toBe(12);
    expect(Number(product.transferCost)).toBe(3);
    expect(Number(product.boxCost)).toBe(5.5);
    expect(Number(product.polytheneCost)).toBe(1.25);
    expect(Number(product.paperCost)).toBe(0.75);
    expect(Number(product.barcodePrinterCost)).toBe(40);
    expect(Number(product.barcodeReaderCost)).toBe(25);
    expect(Number(product.barcodePaperCost)).toBe(2.5);
    expect(Number(product.otherCost)).toBe(10);
    const variants = await prisma.productVariant.findMany({ where: { productId: product.id } });
    expect(variants).toHaveLength(2);
    for (const variant of variants) expect(Number(variant.costPrice)).toBe(400);

    // A variant added later also starts with the product actual cost.
    const added = await createVariant({
      productId: product.id,
      colourId: fx.colours.White.id,
      sizeId: fx.sizes['UK 7'].id,
    }, fx.admin);
    expect(Number(added.costPrice)).toBe(400);
  });

  it('rounds the product actual cost to two decimals and updates all variants on product edit', async () => {
    await signInAdmin();
    const { response, json } = await createProductThroughApi({
      costPrice: 99.99,
      transportCost: 0.02,
      variants: [
        { colourId: fx.colours.Black.id, sizeId: fx.sizes['UK 5'].id },
        { colourId: fx.colours.Tan.id, sizeId: fx.sizes['UK 7'].id },
      ],
    });
    expect(response.status).toBe(201);
    const productId = json.product!.id;
    expect(landedCost(99.99, { transportCost: 0.02 })).toBe(100.01);
    let variants = await prisma.productVariant.findMany({ where: { productId } });
    expect(variants.map((v) => Number(v.costPrice))).toEqual([100.01, 100.01]);

    const update = await updateProductRoute(
      request('PUT', `/api/products/${productId}`, {
        costPrice: 110.5,
        transportCost: 4.25,
        boxCost: 1.1,
        polytheneCost: 0.15,
        otherCost: 0.05,
      }),
      { params: Promise.resolve({ id: productId }) },
    );
    expect(update.status).toBe(200);
    variants = await prisma.productVariant.findMany({ where: { productId } });
    expect(variants.map((v) => Number(v.costPrice))).toEqual([116.05, 116.05]);
    const saved = await prisma.product.findUniqueOrThrow({ where: { id: productId } });
    expect(Number(saved.costPrice)).toBe(110.5);
    expect(Number(saved.transportCost)).toBe(4.25);
    expect(Number(saved.otherCost)).toBe(0.05);

    // Clearing a part recalculates the actual cost for the variants.
    const clear = await updateProductRoute(
      request('PUT', `/api/products/${productId}`, { transportCost: 0 }),
      { params: Promise.resolve({ id: productId }) },
    );
    expect(clear.status).toBe(200);
    variants = await prisma.productVariant.findMany({ where: { productId } });
    expect(variants.map((v) => Number(v.costPrice))).toEqual([111.8, 111.8]);
  });

  it('rejects a negative cost part and leaves the product unchanged', async () => {
    await signInAdmin();
    const { response } = await createProductThroughApi({ transportCost: -1 });
    expect(response.status).toBe(422);
    expect(await prisma.product.count()).toBe(0);
  });
});

describe('cost breakdown: purchase landed cost', () => {
  it('splits the extra cost across mixed lines by unit, rounds to two decimals and updates each variant actual cost', async () => {
    await signInAdmin();
    const product = await prisma.product.create({
      data: {
        productCode: 'TEST-PRD-1',
        name: 'Mixed Purchase Flats',
        designCode: '601',
        categoryId: fx.categories.Flats.id,
        costPrice: 0,
        sellingPrice: 799,
        mrp: 999,
        hsnCode: '6402',
        gstRate: 5,
        variants: {
          create: [
            { colourId: fx.colours.Black.id, sizeId: fx.sizes['UK 5'].id, sku: 'ZB-FL-601-BLK-05', barcodeValue: 'ZB-FL-601-BLK-05', costPrice: 0, sellingPrice: 799, mrp: 999 },
            { colourId: fx.colours.Beige.id, sizeId: fx.sizes['UK 6'].id, sku: 'ZB-FL-601-BEG-06', barcodeValue: 'ZB-FL-601-BEG-06', costPrice: 0, sellingPrice: 799, mrp: 999 },
          ],
        },
      },
      include: { variants: { orderBy: { sku: 'asc' } } },
    });
    const [first, second] = product.variants;
    const supplier = await prisma.supplier.create({ data: { name: 'Cost Test Supplier' } });

    // Total units = 1 + 5 = 6. Extra cost = 6.50 + 2.25 + 1.00 + 0.25 = 10.00.
    // Extra per unit = 10 / 6 = 1.6666..., so landed costs round to 101.67 and 51.67.
    const response = await createPurchaseRoute(request('POST', '/api/purchases', {
      supplierId: supplier.id,
      purchaseDate: '2026-12-29',
      items: [
        { variantId: first.id, quantity: 1, unitCost: 100 },
        { variantId: second.id, quantity: 5, unitCost: 50 },
      ],
      transportCost: 6.5,
      boxCost: 2.25,
      barcodePaperCost: 1,
      otherCost: 0.25,
    }));
    expect(response.status).toBe(201);
    const body = (await response.json()) as { purchase: { id: string; purchaseNumber: string } };
    const purchase = await prisma.purchase.findUniqueOrThrow({ where: { id: body.purchase.id }, include: { items: true } });
    expect(Number(purchase.totalAmount)).toBe(350);
    expect(Number(purchase.transportCost)).toBe(6.5);
    expect(Number(purchase.boxCost)).toBe(2.25);
    expect(Number(purchase.barcodePaperCost)).toBe(1);
    expect(Number(purchase.otherCost)).toBe(0.25);

    const firstLine = purchase.items.find((i) => i.variantId === first.id)!;
    const secondLine = purchase.items.find((i) => i.variantId === second.id)!;
    expect(Number(firstLine.unitCost)).toBe(100);
    expect(Number(secondLine.unitCost)).toBe(50);
    expect(Number(firstLine.landedUnitCost)).toBe(101.67);
    expect(Number(secondLine.landedUnitCost)).toBe(51.67);

    const updatedFirst = await prisma.productVariant.findUniqueOrThrow({ where: { id: first.id } });
    const updatedSecond = await prisma.productVariant.findUniqueOrThrow({ where: { id: second.id } });
    expect(Number(updatedFirst.costPrice)).toBe(101.67);
    expect(Number(updatedSecond.costPrice)).toBe(51.67);

    // Stock was received for both lines.
    const balances = await prisma.inventoryBalance.findMany({ where: { variantId: { in: [first.id, second.id] } } });
    expect(balances.find((b) => b.variantId === first.id)?.onHand).toBe(1);
    expect(balances.find((b) => b.variantId === second.id)?.onHand).toBe(5);
  });

  it('handles a single-unit purchase and a purchase without extra costs', async () => {
    await signInAdmin();
    const { json } = await createProductThroughApi({
      designCode: '502',
      name: 'Single Unit Flats',
      variants: [{ colourId: fx.colours.Black.id, sizeId: fx.sizes['UK 5'].id }],
    });
    const variant = await prisma.productVariant.findFirstOrThrow({ where: { productId: json.product!.id } });
    const supplier = await prisma.supplier.create({ data: { name: 'Single Unit Supplier' } });

    const withExtras = await createPurchaseRoute(request('POST', '/api/purchases', {
      supplierId: supplier.id,
      items: [{ variantId: variant.id, quantity: 1, unitCost: 200 }],
      transferCost: 5.55,
      otherCost: 0.45,
    }));
    expect(withExtras.status).toBe(201);
    let updated = await prisma.productVariant.findUniqueOrThrow({ where: { id: variant.id } });
    expect(Number(updated.costPrice)).toBe(206);

    const withoutExtras = await createPurchaseRoute(request('POST', '/api/purchases', {
      supplierId: supplier.id,
      items: [{ variantId: variant.id, quantity: 2, unitCost: 150 }],
    }));
    expect(withoutExtras.status).toBe(201);
    updated = await prisma.productVariant.findUniqueOrThrow({ where: { id: variant.id } });
    expect(Number(updated.costPrice)).toBe(150);
    const latest = await prisma.purchase.findFirstOrThrow({ where: { items: { some: { variantId: variant.id } } }, orderBy: { createdAt: 'desc' }, include: { items: true } });
    expect(Number(latest.items[0].landedUnitCost)).toBe(150);
  });

  it('saves purchase extra costs as Accounts expenses grouped by category', async () => {
    await signInAdmin();
    const { json } = await createProductThroughApi({
      designCode: '504',
      name: 'Expense Breakdown Flats',
      variants: [{ colourId: fx.colours.Black.id, sizeId: fx.sizes['UK 5'].id }],
    });
    const variant = await prisma.productVariant.findFirstOrThrow({ where: { productId: json.product!.id } });
    const supplier = await prisma.supplier.create({ data: { name: 'Expense Supplier' } });
    const bank = await prisma.bankAccount.create({ data: { accountHolder: 'Test Co', bankName: 'HDFC', accountNumber: '123456', ifsc: 'HDFC0000001' } });

    const response = await createPurchaseRoute(request('POST', '/api/purchases', {
      supplierId: supplier.id,
      purchaseDate: '2026-12-29',
      items: [{ variantId: variant.id, quantity: 2, unitCost: 100 }],
      recordExpense: true,
      bankAccountId: bank.id,
      paidBy: 'Abhinav',
      expenseTransactionId: 'TXN-EXTRA-1',
      transportCost: 6.5,
      transferCost: 3.5,
      boxCost: 2.5,
      polytheneCost: 1,
      paperCost: 0.5,
      barcodePrinterCost: 20,
      barcodeReaderCost: 5,
      barcodePaperCost: 1,
      otherCost: 2,
    }));
    expect(response.status).toBe(201);
    const body = (await response.json()) as { purchase: { id: string; purchaseNumber: string } };
    const purchaseNumber = body.purchase.purchaseNumber;
    const expenses = await prisma.expense.findMany({ orderBy: { category: 'asc' } });

    const stock = expenses.find((e) => e.category === 'STOCK')!;
    expect(Number(stock.amount)).toBe(200);
    expect(stock.purchaseId).toBe(body.purchase.id);
    expect(stock.transactionId).toBe('TXN-EXTRA-1');
    const extras = expenses.filter((e) => e.category !== 'STOCK');
    expect(Object.fromEntries(extras.map((e) => [e.category, Number(e.amount)]))).toEqual({
      TRANSPORT: 10,
      PACKAGING: 4,
      BARCODE_SUPPLIES: 26,
      OTHER: 2,
    });
    for (const e of extras) {
      expect(e.purchaseId).toBeNull();
      expect(e.transactionId).toBeNull();
      expect(e.bankAccountId).toBe(bank.id);
      expect(e.paidBy).toBe('Abhinav');
      expect(e.spentOn.toISOString()).toContain('2026-12-29');
      expect(e.description).toContain(purchaseNumber);
      expect(e.notes).toContain(purchaseNumber);
    }
    expect(expenses.reduce((sum, e) => sum + Number(e.amount), 0)).toBe(242);
  });

  it('saves extra cost expenses without the optional STOCK expense, and saves none when there are no extras', async () => {
    await signInAdmin();
    const { json } = await createProductThroughApi({
      designCode: '505',
      name: 'Extra Only Flats',
      variants: [{ colourId: fx.colours.Black.id, sizeId: fx.sizes['UK 5'].id }],
    });
    const variant = await prisma.productVariant.findFirstOrThrow({ where: { productId: json.product!.id } });
    const supplier = await prisma.supplier.create({ data: { name: 'Extra Only Supplier' } });

    const withExtras = await createPurchaseRoute(request('POST', '/api/purchases', {
      supplierId: supplier.id,
      items: [{ variantId: variant.id, quantity: 1, unitCost: 150 }],
      transportCost: 7.25,
      otherCost: 1.75,
    }));
    expect(withExtras.status).toBe(201);
    const expenses = await prisma.expense.findMany({ orderBy: { category: 'asc' } });
    expect(expenses.map((e) => [e.category, Number(e.amount)])).toEqual([['OTHER', 1.75], ['TRANSPORT', 7.25]]);
    expect(await prisma.purchase.findFirstOrThrow({ where: { id: ((await withExtras.json()) as { purchase: { id: string } }).purchase.id } })).toBeTruthy();
    expect(await prisma.expense.count({ where: { category: 'STOCK' } })).toBe(0);

    const withoutExtras = await createPurchaseRoute(request('POST', '/api/purchases', {
      supplierId: supplier.id,
      items: [{ variantId: variant.id, quantity: 1, unitCost: 150 }],
    }));
    expect(withoutExtras.status).toBe(201);
    expect(await prisma.expense.count()).toBe(2);
  });

  it('rejects a negative cost part without creating a purchase or changing stock', async () => {
    await signInAdmin();
    const { json } = await createProductThroughApi({
      designCode: '503',
      name: 'Invalid Breakdown Flats',
      variants: [{ colourId: fx.colours.Black.id, sizeId: fx.sizes['UK 5'].id }],
    });
    const variant = await prisma.productVariant.findFirstOrThrow({ where: { productId: json.product!.id } });
    const supplier = await prisma.supplier.create({ data: { name: 'Invalid Supplier' } });

    const response = await createPurchaseRoute(request('POST', '/api/purchases', {
      supplierId: supplier.id,
      items: [{ variantId: variant.id, quantity: 1, unitCost: 200 }],
      boxCost: -5,
    }));
    expect(response.status).toBe(422);
    expect(await prisma.purchase.count()).toBe(0);
    expect(Number((await prisma.productVariant.findUniqueOrThrow({ where: { id: variant.id } })).costPrice)).toBe(300);
    expect((await prisma.inventoryBalance.findUniqueOrThrow({ where: { variantId: variant.id } })).onHand).toBe(0);
  });
});
