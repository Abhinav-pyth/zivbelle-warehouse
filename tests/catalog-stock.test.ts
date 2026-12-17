import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { applyMovement, TX_OPTIONS } from '@/lib/inventory';
import { createProduct, createVariant, updateVariant } from '@/lib/products';
import { createTestProduct, expectApiError, getBalance, resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;
beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('TEST 1: product creation, unique SKUs and barcodes', () => {
  it('generates SKUs, Code 128 barcode records, balances and OPENING movements', async () => {
    const product = await createProduct(
      {
        name: 'Everyday Flats', designCode: '101', categoryId: fx.categories.Flats.id, costPrice: 320, sellingPrice: 699, mrp: 999, hsnCode: '6402', gstRate: 5,
        variants: [
          { colourId: fx.colours.Black.id, sizeId: fx.sizes['UK 5'].id, openingStock: 10 },
          { colourId: fx.colours.Beige.id, sizeId: fx.sizes['UK 6'].id, openingStock: 0 },
        ],
      },
      fx.admin,
    );
    expect(product.productCode).toMatch(/^ZB-PRD-/);
    const variants = await prisma.productVariant.findMany({ where: { productId: product.id }, include: { barcodes: true, balance: true, colour: true, size: true }, orderBy: { sku: 'asc' } });
    expect(variants.map((v) => v.sku)).toEqual(['ZB-FL-101-BEG-06', 'ZB-FL-101-BLK-05']);
    for (const v of variants) {
      expect(v.barcodeValue).toBe(v.sku);
      expect(v.barcodes).toHaveLength(1);
      expect(v.barcodes[0].format).toBe('CODE128');
      expect(v.barcodes[0].value).toBe(v.sku);
      expect(v.barcodeValue).not.toBe(v.gtin ?? '');
    }
    const black = variants.find((v) => v.sku === 'ZB-FL-101-BLK-05')!;
    const beige = variants.find((v) => v.sku === 'ZB-FL-101-BEG-06')!;
    expect(black.balance?.onHand).toBe(10);
    expect(black.balance?.openingStock).toBe(10);
    expect(beige.balance?.onHand).toBe(0);
    const opening = await prisma.inventoryMovement.findMany({ where: { variantId: black.id } });
    expect(opening).toHaveLength(1);
    expect(opening[0].type).toBe('OPENING');
    expect(opening[0].quantity).toBe(10);
    expect(opening[0].onHandDelta).toBe(10);
    expect(opening[0].balanceOnHand).toBe(10);
    expect(await prisma.inventoryMovement.count({ where: { variantId: beige.id } })).toBe(0);
  });

  it('rejects duplicate design code, duplicate variant combination and duplicate SKU', async () => {
    const created = await createTestProduct(fx, { designCode: '101', variants: [{ colour: 'Black', size: 'UK 5', openingStock: 3 }] });
    await expectApiError(
      () => createProduct({ name: 'Duplicate', designCode: '101', categoryId: fx.categories.Flats.id, costPrice: 1, sellingPrice: 2, mrp: 2, hsnCode: '6402', gstRate: 5 }, fx.admin),
      'DUPLICATE_DESIGN', 409,
    );
    await expectApiError(
      () => createProduct(
        {
          name: 'Dup Combo', designCode: '102', categoryId: fx.categories.Flats.id, costPrice: 1, sellingPrice: 2, mrp: 2, hsnCode: '6402', gstRate: 5,
          variants: [
            { colourId: fx.colours.Black.id, sizeId: fx.sizes['UK 5'].id },
            { colourId: fx.colours.Black.id, sizeId: fx.sizes['UK 5'].id },
          ],
        },
        fx.admin,
      ),
      'DUPLICATE_VARIANT', 422,
    );
    await expectApiError(
      () => createVariant({ productId: created.product.id, colourId: fx.colours.Beige.id, sizeId: fx.sizes['UK 5'].id, sku: 'ZB-FL-101-BLK-05' }, fx.admin),
      'DUPLICATE_SKU', 409,
    );
    // A failing variant must not leave a partially created product.
    await expectApiError(
      () => createProduct(
        {
          name: 'Partial', designCode: '777', categoryId: fx.categories.Flats.id, costPrice: 1, sellingPrice: 2, mrp: 2, hsnCode: '6402', gstRate: 5,
          variants: [{ colourId: fx.colours.Beige.id, sizeId: fx.sizes['UK 6'].id, sku: 'ZB-FL-101-BLK-05' }],
        },
        fx.admin,
      ),
      'DUPLICATE_SKU', 409,
    );
    expect(await prisma.product.count({ where: { designCode: '777' } })).toBe(0);
    expect(await prisma.productVariant.count({ where: { productId: created.product.id } })).toBe(1);
  });

  it('creates a new variant for an existing product with generated SKU and balance', async () => {
    const created = await createTestProduct(fx, { designCode: '101', variants: [{ colour: 'Black', size: 'UK 5', openingStock: 1 }] });
    const variant = await createVariant({ productId: created.product.id, colourId: fx.colours.Beige.id, sizeId: fx.sizes['UK 6'].id, openingStock: 4 }, fx.manager);
    expect(variant.sku).toBe('ZB-FL-101-BEG-06');
    expect((await getBalance(variant.id)).onHand).toBe(4);
    expect(await prisma.barcode.count({ where: { variantId: variant.id, format: 'CODE128' } })).toBe(1);
  });
});

describe('stock ledger, idempotency and controlled negative stock', () => {
  it('records stock-in and stock-out as movements and rejects overselling without changing stock', async () => {
    const { variants } = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 10 }] });
    const v = variants[0];

    const stockIn = await prisma.$transaction((tx) => applyMovement(tx, {
      variantId: v.id, type: 'STOCK_IN', onHandDelta: 5, reason: 'GRN-1', referenceType: 'PURCHASE', referenceId: 'GRN-1', createdById: fx.staff.id, idempotencyKey: 'stock-in-1',
    }), TX_OPTIONS);
    expect(stockIn.duplicate).toBe(false);
    expect(stockIn.movement.type).toBe('STOCK_IN');
    expect(stockIn.balance.onHand).toBe(15);

    // Same idempotency key again: no new movement, no second stock increase.
    const duplicate = await prisma.$transaction((tx) => applyMovement(tx, {
      variantId: v.id, type: 'STOCK_IN', onHandDelta: 5, reason: 'GRN-1 retry', createdById: fx.staff.id, idempotencyKey: 'stock-in-1',
    }), TX_OPTIONS);
    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.movement.id).toBe(stockIn.movement.id);
    const afterDup = await getBalance(v.id);
    expect(afterDup.onHand).toBe(15);
    expect(afterDup.totalReceived).toBe(5);
    expect(await prisma.inventoryMovement.count({ where: { variantId: v.id, type: 'STOCK_IN' } })).toBe(1);

    // Stock out reduces on hand and writes a movement.
    const stockOut = await prisma.$transaction((tx) => applyMovement(tx, {
      variantId: v.id, type: 'STOCK_OUT', onHandDelta: -3, reason: 'Sample sent to photographer', createdById: fx.staff.id,
    }), TX_OPTIONS);
    expect(stockOut.balance.onHand).toBe(12);
    expect(stockOut.movement.onHandDelta).toBe(-3);

    // Stock out beyond available stock fails and changes nothing.
    const before = await getBalance(v.id);
    await expectApiError(() => prisma.$transaction((tx) => applyMovement(tx, {
      variantId: v.id, type: 'STOCK_OUT', onHandDelta: -100, reason: 'Too much', createdById: fx.staff.id,
    }), TX_OPTIONS), 'INSUFFICIENT_STOCK', 409);
    const after = await getBalance(v.id);
    expect(after.onHand).toBe(before.onHand);
    expect(await prisma.inventoryMovement.count({ where: { variantId: v.id } })).toBe(3); // OPENING + STOCK_IN + STOCK_OUT
  });

  it('allows negative stock only for an administrator with an explicit reason, and records it', async () => {
    const { variants } = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 10 }] });
    const v = variants[0];

    await expectApiError(() => prisma.$transaction((tx) => applyMovement(tx, {
      variantId: v.id, type: 'ADJUSTMENT', onHandDelta: -20, reason: 'Stock missing', allowNegative: true, actorRole: 'WAREHOUSE_MANAGER', createdById: fx.manager.id,
    }), TX_OPTIONS), 'NEGATIVE_STOCK_FORBIDDEN', 403);
    expect((await getBalance(v.id)).onHand).toBe(10);

    await expectApiError(() => prisma.$transaction((tx) => applyMovement(tx, {
      variantId: v.id, type: 'ADJUSTMENT', onHandDelta: -20, allowNegative: true, actorRole: 'ADMIN', createdById: fx.admin.id,
    }), TX_OPTIONS), 'REASON_REQUIRED', 422);

    // An administrator without allowNegative still cannot go below zero.
    await expectApiError(() => prisma.$transaction((tx) => applyMovement(tx, {
      variantId: v.id, type: 'ADJUSTMENT', onHandDelta: -11, reason: 'Normal adjustment', allowNegative: false, actorRole: 'ADMIN', createdById: fx.admin.id,
    }), TX_OPTIONS), 'INSUFFICIENT_STOCK', 409);

    const result = await prisma.$transaction((tx) => applyMovement(tx, {
      variantId: v.id, type: 'ADJUSTMENT', onHandDelta: -20, reason: 'Physical count found shortage', allowNegative: true, actorRole: 'ADMIN', createdById: fx.admin.id,
    }), TX_OPTIONS);
    expect(result.balance.onHand).toBe(-10);
    expect(result.movement.type).toBe('ADJUSTMENT');
    expect(result.movement.onHandDelta).toBe(-20);
    expect(result.movement.balanceOnHand).toBe(-10);
    expect(result.movement.reason).toBe('Physical count found shortage');
    expect(result.movement.createdById).toBe(fx.admin.id);
  });
});

describe('SKU edits and barcode consistency', () => {
  it('updates barcode records atomically with an admin SKU change and blocks unsafe changes', async () => {
    const created = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 2 }] });
    const v = created.variants[0];

    await expectApiError(() => updateVariant(v.id, { sku: 'ZB-FL-901-BLK-05' }, fx.manager), 'SKU_EDIT_FORBIDDEN', 403);

    const updated = await updateVariant(v.id, { sku: 'ZB-FL-901-BLK-05' }, fx.admin);
    expect(updated.sku).toBe('ZB-FL-901-BLK-05');
    expect(updated.barcodeValue).toBe('ZB-FL-901-BLK-05');
    const barcode = await prisma.barcode.findFirstOrThrow({ where: { variantId: v.id, format: 'CODE128' } });
    expect(barcode.value).toBe('ZB-FL-901-BLK-05');

    // Once a label is printed, the SKU is locked.
    await prisma.barcode.update({ where: { id: barcode.id }, data: { printCount: 1 } });
    await expectApiError(() => updateVariant(v.id, { sku: 'ZB-FL-902-BLK-05' }, fx.admin), 'SKU_PRINTED', 409);
    const unchanged = await prisma.productVariant.findUniqueOrThrow({ where: { id: v.id }, include: { barcodes: true } });
    expect(unchanged.sku).toBe('ZB-FL-901-BLK-05');
    expect(unchanged.barcodes.find((b) => b.format === 'CODE128')?.value).toBe('ZB-FL-901-BLK-05');
  });
});
