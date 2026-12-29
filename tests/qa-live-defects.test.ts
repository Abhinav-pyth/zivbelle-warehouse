import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { prisma } from '@/lib/db';
import {
  isValidEmail,
  isValidGstin,
  isValidIndianMobile,
  isValidPinCode,
  normalizeIndianPhone,
} from '@/lib/validation';
import { createOrder, orderInclude } from '@/lib/orders';
import { createProduct, createVariant } from '@/lib/products';
import { createContact } from '@/lib/contacts';
import { applyMovement, reverseMovement, TX_OPTIONS } from '@/lib/inventory';
import { reconcileStockLedger } from '@/lib/stock-integrity';
import { getBackupStatus } from '@/lib/backup';
import {
  PRODUCT_LABEL_MM,
  PRODUCT_LABEL_PORTRAIT_MM,
  MM_TO_PT,
  generateProductLabelsPdf,
} from '@/lib/barcode';
import {
  assertProductCompliance,
  checkGstRate,
  checkGtin,
  checkHsnCode,
  checkMrpAndSelling,
} from '@/lib/product-compliance';
import { createTestProduct, expectApiError, getBalance, resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;

beforeAll(() => undefined);
afterAll(async () => {
  await prisma.$disconnect();
});
beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});

function orderInput(overrides: Partial<Parameters<typeof createOrder>[0]> = {}) {
  return {
    channelCode: 'WEBSITE',
    paymentStatus: 'COD' as const,
    customer: {
      name: 'Test Buyer',
      phone: '9876543210',
      email: 'buyer@example.com',
      addressLine1: '12 MG Road',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
    },
    items: [],
    ...overrides,
  };
}

describe('P1 order validation', () => {
  it('validates Indian mobile, PIN code, email and GSTIN formats', () => {
    expect(isValidIndianMobile('9876543210')).toBe(true);
    expect(isValidIndianMobile('+91 98765 43210')).toBe(true);
    expect(isValidIndianMobile('09876543210')).toBe(true);
    expect(normalizeIndianPhone('+91 98765 43210')).toBe('9876543210');
    expect(isValidIndianMobile('12345')).toBe(false);
    expect(isValidIndianMobile('98765432101')).toBe(false);
    expect(isValidIndianMobile('5876543210')).toBe(false);
    expect(isValidIndianMobile('98765abcde')).toBe(false);
    expect(isValidPinCode('452001')).toBe(true);
    expect(isValidPinCode('45200')).toBe(false);
    expect(isValidPinCode('4520011')).toBe(false);
    expect(isValidEmail('buyer@example.com')).toBe(true);
    expect(isValidEmail('buyer@')).toBe(false);
    expect(isValidGstin('23AABCS1234F1Z5')).toBe(true);
    expect(isValidGstin('23AABCS1234F1Z')).toBe(false);
  });

  it('accepts a valid order, normalises the phone and reconciles totals', async () => {
    const product = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }] });
    const sku = product.variants[0].sku;
    const order = await createOrder(orderInput({
      customer: { ...orderInput().customer, phone: '+91 98765 43210' },
      items: [{ sku, quantity: 2, unitPrice: 799.5 }],
      shippingCharges: 49.99,
      discount: 100.1,
    }));
    expect(order.customer.phone).toBe('9876543210');
    expect(Number(order.subtotal)).toBe(1599);
    expect(Number(order.shippingCharges)).toBe(49.99);
    expect(Number(order.discount)).toBe(100.1);
    expect(Number(order.totalAmount)).toBe(1548.89);
  });

  it('rejects empty and invalid customer details on the server', async () => {
    const product = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }] });
    const sku = product.variants[0].sku;
    await expectApiError(() => createOrder(orderInput({ customer: { ...orderInput().customer, name: ' ' }, items: [{ sku, quantity: 1 }] })), 'INVALID_CUSTOMER_NAME', 422);
    await expectApiError(() => createOrder(orderInput({ customer: { ...orderInput().customer, phone: '' }, items: [{ sku, quantity: 1 }] })), 'INVALID_PHONE', 422);
    await expectApiError(() => createOrder(orderInput({ customer: { ...orderInput().customer, phone: '12345' }, items: [{ sku, quantity: 1 }] })), 'INVALID_PHONE', 422);
    await expectApiError(() => createOrder(orderInput({ customer: { ...orderInput().customer, pincode: '45200' }, items: [{ sku, quantity: 1 }] })), 'INVALID_PINCODE', 422);
    await expectApiError(() => createOrder(orderInput({ customer: { ...orderInput().customer, email: 'not-an-email' }, items: [{ sku, quantity: 1 }] })), 'INVALID_EMAIL', 422);
    await expectApiError(() => createOrder(orderInput({ customer: { ...orderInput().customer, addressLine1: '' }, items: [{ sku, quantity: 1 }] })), 'INVALID_ADDRESS', 422);
    await expectApiError(() => createOrder(orderInput({ items: [{ sku: 'NO-SUCH-SKU', quantity: 1 }] })), 'VARIANT_NOT_FOUND', 422);
    await expectApiError(() => createOrder(orderInput({ items: [{ sku, quantity: 0 }] })), 'INVALID_QUANTITY', 422);
    await expectApiError(() => createOrder(orderInput({ items: [{ sku, quantity: 1.5 }] })), 'INVALID_QUANTITY', 422);
    await expectApiError(() => createOrder(orderInput({ items: [{ sku, quantity: 1, unitPrice: -5 }] })), 'INVALID_PRICE', 422);
    expect(await prisma.order.count()).toBe(0);
  });

  it('applies the maximum discount rule and blocks a negative total', async () => {
    const product = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }] });
    const sku = product.variants[0].sku;
    await expectApiError(
      () => createOrder(orderInput({ items: [{ sku, quantity: 1, unitPrice: 500 }], discount: 500.01 })),
      'INVALID_DISCOUNT', 422,
    );
    await expectApiError(
      () => createOrder(orderInput({ items: [{ sku, quantity: 1, unitPrice: 500 }], shippingCharges: 50, discount: 600 })),
      'INVALID_DISCOUNT', 422,
    );
    // Boundary: discount equal to the eligible subtotal is allowed.
    const ok = await createOrder(orderInput({ items: [{ sku, quantity: 1, unitPrice: 500 }], discount: 500 }));
    expect(Number(ok.totalAmount)).toBe(0);
    // Authorized override can discount shipping too, but the total cannot be negative.
    const withOverride = await createOrder(orderInput({
      items: [{ sku, quantity: 1, unitPrice: 500 }], shippingCharges: 50, discount: 550, allowDiscountOverride: true,
    }));
    expect(Number(withOverride.totalAmount)).toBe(0);
    await expectApiError(
      () => createOrder(orderInput({ items: [{ sku, quantity: 1, unitPrice: 500 }], shippingCharges: 50, discount: 551, allowDiscountOverride: true })),
      'INVALID_DISCOUNT', 422,
    );
  });

  it('rejects an inactive SKU', async () => {
    const product = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }] });
    const sku = product.variants[0].sku;
    await prisma.productVariant.update({ where: { id: product.variants[0].id }, data: { isActive: false } });
    await expectApiError(() => createOrder(orderInput({ items: [{ sku, quantity: 1 }] })), 'VARIANT_INACTIVE', 422);
  });
});

describe('P1 product variant creation', () => {
  const baseVariant = () => ({
    productId: '',
    colourId: fx.colours.Black.id,
    sizeId: fx.sizes['UK 5'].id,
  });

  it('requires product, colour and size explicitly', async () => {
    await expect(createVariant(baseVariant(), fx.admin)).rejects.toThrow();
    await expect(createVariant({ ...baseVariant(), productId: fx.categories.Flats.id, colourId: 'missing' }, fx.admin)).rejects.toThrow();
    const product = await createTestProduct(fx, { designCode: '701', variants: [] });
    await expect(createVariant({ ...baseVariant(), productId: product.product.id, sizeId: 'missing' }, fx.admin)).rejects.toThrow();
  });

  it('blocks duplicate product + colour + size, duplicate SKU and duplicate GTIN', async () => {
    const product = await createTestProduct(fx, { designCode: '702', variants: [{ colour: 'Black', size: 'UK 5', openingStock: 0 }] });
    await expectApiError(
      () => createVariant({ productId: product.product.id, colourId: fx.colours.Black.id, sizeId: fx.sizes['UK 5'].id }, fx.admin),
      'DUPLICATE_VARIANT', 409,
    );
    await expectApiError(
      () => createVariant({ productId: product.product.id, colourId: fx.colours.Beige.id, sizeId: fx.sizes['UK 6'].id, sku: product.variants[0].sku }, fx.admin),
      'DUPLICATE_SKU', 409,
    );
    const created = await createVariant(
      { productId: product.product.id, colourId: fx.colours.Beige.id, sizeId: fx.sizes['UK 6'].id, gtin: '4006381333931' },
      fx.admin,
    );
    expect(created.gtin).toBe('4006381333931');
    await expectApiError(
      () => createVariant({ productId: product.product.id, colourId: fx.colours.White.id, sizeId: fx.sizes['UK 7'].id, gtin: '4006381333931' }, fx.admin),
      'DUPLICATE_GTIN', 409,
    );
  });

  it('rejects an invalid GTIN check digit and MRP below selling price', async () => {
    const product = await createTestProduct(fx, { designCode: '703', variants: [] });
    await expectApiError(
      () => createVariant({ productId: product.product.id, colourId: fx.colours.Black.id, sizeId: fx.sizes['UK 5'].id, gtin: '4006381333932' }, fx.admin),
      'COMPLIANCE_ERROR', 422,
    );
    await expectApiError(
      () => createVariant({ productId: product.product.id, colourId: fx.colours.Black.id, sizeId: fx.sizes['UK 5'].id, sellingPrice: 900, mrp: 800 }, fx.admin),
      'COMPLIANCE_ERROR', 422,
    );
  });

  it('prevents duplicate variant rows at database level and keeps existing SKUs stable', async () => {
    const product = await createTestProduct(fx, { designCode: '704', variants: [{ colour: 'Black', size: 'UK 5', openingStock: 0 }] });
    const original = product.variants[0];
    await expect(
      prisma.productVariant.create({
        data: {
          productId: product.product.id,
          colourId: fx.colours.Black.id,
          sizeId: fx.sizes['UK 5'].id,
          sku: 'ZB-DB-UNIQUE-TEST',
          barcodeValue: 'ZB-DB-UNIQUE-TEST',
          costPrice: 100,
          sellingPrice: 200,
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.productVariant.create({
        data: {
          productId: product.product.id,
          colourId: fx.colours.Beige.id,
          sizeId: fx.sizes['UK 6'].id,
          sku: original.sku,
          barcodeValue: 'OTHER-BARCODE-1',
          costPrice: 100,
          sellingPrice: 200,
        },
      }),
    ).rejects.toThrow();
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: original.id } })).sku).toBe(original.sku);
  });
});

describe('P1 supplier and contact validation', () => {
  it('normalises contact phones and validates email and alternate phone', async () => {
    const contact = await createContact({
      name: 'Ramesh Courier', category: 'COURIER', phone: '+91 98765 43210', altPhone: '98260 11122', email: 'ramesh@example.com',
    }, fx.admin);
    expect(contact.phone).toBe('9876543210');
    expect(contact.altPhone).toBe('9826011122');
    await expect(createContact({ name: 'No Phone', category: 'OFFICE', phone: '' }, fx.admin)).rejects.toThrow();
    await expect(createContact({ name: 'Bad Alt', category: 'OFFICE', phone: '9876543210', altPhone: 'abc' }, fx.admin)).rejects.toThrow();
    await expect(createContact({ name: 'Bad Email', category: 'OFFICE', phone: '9876543210', email: 'bad@' }, fx.admin)).rejects.toThrow();
  });

  it('validates supplier mobile, email and GSTIN formats on the shared rules', () => {
    expect(isValidIndianMobile('0731 400000')).toBe(false);
    expect(isValidIndianMobile('9826011122')).toBe(true);
    expect(isValidEmail('supplier@example.com')).toBe(true);
    expect(isValidEmail('supplier@example')).toBe(false);
    expect(isValidGstin('23AABCS1234F1Z5')).toBe(true);
    expect(isValidGstin('23AABCS1234F1Z')).toBe(false);
  });
});

describe('P1 inventory integrity', () => {
  it('blocks edits and deletes on historical ledger rows', async () => {
    const product = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 2 }] });
    const movement = await prisma.inventoryMovement.findFirstOrThrow({ where: { variantId: product.variants[0].id } });
    await expect(
      prisma.inventoryMovement.update({ where: { id: movement.id }, data: { quantity: 99 } }),
    ).rejects.toThrow();
    await expect(
      prisma.inventoryMovement.delete({ where: { id: movement.id } }),
    ).rejects.toThrow();
    expect(await prisma.inventoryMovement.count({ where: { id: movement.id } })).toBe(1);
  });

  it('does not deduct stock twice for the same idempotency key and blocks negative stock', async () => {
    const product = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 3 }] });
    const variantId = product.variants[0].id;
    const first = await prisma.$transaction((tx) => applyMovement(tx, {
      variantId, type: 'STOCK_OUT', onHandDelta: -2, reason: 'Test out', idempotencyKey: 'qa-stockout-1',
    }), TX_OPTIONS);
    const second = await prisma.$transaction((tx) => applyMovement(tx, {
      variantId, type: 'STOCK_OUT', onHandDelta: -2, reason: 'Test out', idempotencyKey: 'qa-stockout-1',
    }), TX_OPTIONS);
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    expect((await getBalance(variantId)).onHand).toBe(1);
    await expectApiError(
      () => prisma.$transaction((tx) => applyMovement(tx, { variantId, type: 'STOCK_OUT', onHandDelta: -5, reason: 'Too many' }), TX_OPTIONS),
      'INSUFFICIENT_STOCK', 409,
    );
    expect((await getBalance(variantId)).onHand).toBe(1);
    // A negative exception needs an administrator and a reason.
    await expectApiError(
      () => prisma.$transaction((tx) => applyMovement(tx, { variantId, type: 'STOCK_OUT', onHandDelta: -5, reason: 'Damaged', allowNegative: true, actorRole: 'WAREHOUSE_MANAGER' }), TX_OPTIONS),
      'NEGATIVE_STOCK_FORBIDDEN', 403,
    );
  });

  it('reverses a movement with a new row and keeps the original unchanged', async () => {
    const product = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 1 }] });
    const variantId = product.variants[0].id;
    const movement = await prisma.inventoryMovement.findFirstOrThrow({ where: { variantId } });
    const result = await prisma.$transaction((tx) => reverseMovement(tx, { originalMovementId: movement.id, reason: 'Wrong opening' }), TX_OPTIONS);
    expect(result.duplicate).toBe(false);
    expect(result.movement.reversalOfId).toBe(movement.id);
    expect(result.movement.onHandDelta).toBe(-movement.onHandDelta);
    expect((await getBalance(variantId)).onHand).toBe(0);
    const original = await prisma.inventoryMovement.findUniqueOrThrow({ where: { id: movement.id } });
    expect(original.onHandDelta).toBe(movement.onHandDelta);
  });

  it('reconciles the balance against the ledger and reports mismatches', async () => {
    const product = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 4 }] });
    const ok = await reconcileStockLedger();
    expect(ok.ok).toBe(true);
    expect(ok.mismatches).toHaveLength(0);
    // Simulate a data problem in the test database only.
    await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS "InventoryMovement_no_delete"');
    await prisma.inventoryBalance.update({ where: { variantId: product.variants[0].id }, data: { onHand: 99 } });
    await prisma.$executeRawUnsafe(`CREATE TRIGGER IF NOT EXISTS "InventoryMovement_no_delete" BEFORE DELETE ON "InventoryMovement" BEGIN SELECT RAISE(ABORT, 'InventoryMovement is append-only and cannot be deleted'); END`);
    const bad = await reconcileStockLedger();
    expect(bad.ok).toBe(false);
    expect(bad.mismatches[0]).toMatchObject({ balanceOnHand: 99, ledgerOnHand: 4, difference: 95 });
  });
});

describe('P2 product compliance', () => {
  it('validates HSN, GST rate, GTIN, MRP and selling price', async () => {
    expect(checkHsnCode('6402')).toBeNull();
    expect(checkHsnCode('64')).not.toBeNull();
    expect(checkHsnCode('64021')).toBeNull(); // 5-digit HSN is within 4 to 8 digits
    expect(checkHsnCode('')).not.toBeNull();
    expect(checkGstRate(5)).toBeNull();
    expect(checkGstRate(7)).not.toBeNull();
    expect(checkGstRate(-1)).not.toBeNull();
    expect(checkGtin('4006381333931')).toBeNull();
    expect(checkGtin('4006381333932')).not.toBeNull();
    expect(checkGtin(null)).toBeNull();
    expect(checkMrpAndSelling(999, 799)).toBeNull();
    expect(checkMrpAndSelling(799, 799)).toBeNull();
    expect(checkMrpAndSelling(500, 799)).not.toBeNull();
    expect(() => assertProductCompliance({ hsnCode: 'abc', gstRate: 7, mrp: 500, sellingPrice: 800 })).toThrow();
  });

  it('rejects a product with bad compliance data and does not change existing products', async () => {
    await expectApiError(
      () => createProduct({
        name: 'Bad HSN Shoe', designCode: '801', categoryId: fx.categories.Flats.id, costPrice: 100,
        sellingPrice: 200, mrp: 250, hsnCode: 'AB', gstRate: 5,
      }, fx.admin),
      'COMPLIANCE_ERROR', 422,
    );
    const good = await createProduct({
      name: 'Good Shoe', designCode: '802', categoryId: fx.categories.Flats.id, costPrice: 100,
      sellingPrice: 200, mrp: 250, hsnCode: '6402', gstRate: 5,
    }, fx.admin);
    expect(good.hsnCode).toBe('6402');
    expect(await prisma.product.count()).toBe(1);
  });
});

describe('P2 barcode label printing', () => {
  it('produces landscape 50 x 25 mm and portrait 25 x 50 mm pages at 203 and 300 DPI', async () => {
    const labels = [{ productName: 'AIRA', colour: 'Beige', size: '37', sku: 'ZB-FL-101-BEG-37', mrp: 999 }];
    const landscape = await PDFDocument.load(await generateProductLabelsPdf(labels, { orientation: 'landscape', dpi: 203 }));
    const portrait = await PDFDocument.load(await generateProductLabelsPdf(labels, { orientation: 'portrait', dpi: 300 }));
    const l = landscape.getPage(0).getSize();
    const p = portrait.getPage(0).getSize();
    expect(l.width / MM_TO_PT).toBeCloseTo(PRODUCT_LABEL_MM.width, 4);
    expect(l.height / MM_TO_PT).toBeCloseTo(PRODUCT_LABEL_MM.height, 4);
    expect(p.width / MM_TO_PT).toBeCloseTo(PRODUCT_LABEL_PORTRAIT_MM.width, 4);
    expect(p.height / MM_TO_PT).toBeCloseTo(PRODUCT_LABEL_PORTRAIT_MM.height, 4);
    const raw = new TextDecoder().decode(portrait.save ? new Uint8Array(await portrait.save()) : new Uint8Array());
    expect(raw).not.toContain('/Image');
  });
});

describe('P0 backup status reporting', () => {
  it('reports the latest backup age, durable copies and clear warnings', async () => {
    const status = await getBackupStatus();
    expect(status.generatedAt).toBeTruthy();
    expect(typeof status.totalBackups).toBe('number');
    expect(Array.isArray(status.warnings)).toBe(true);
    expect(status.storage).toBeDefined();
    if (!status.latestBackup) {
      expect(status.warnings.join(' ')).toMatch(/No backup file found/);
    }
    if (status.latestBackup && !status.latestBackupDurable) {
      expect(status.warnings.join(' ')).toMatch(/only on this server/);
    }
  });
});

describe('order include sanity', () => {
  it('keeps the order detail shape available to the UI', () => {
    expect(orderInclude).toBeTruthy();
  });
});
