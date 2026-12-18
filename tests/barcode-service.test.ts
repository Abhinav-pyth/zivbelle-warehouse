import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { registerBarcode } from '@/lib/barcode-service';
import { createProduct } from '@/lib/products';
import { resetDatabase, seedBase } from './helpers';

let fx: Awaited<ReturnType<typeof seedBase>>;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});

describe('barcode registration', () => {
  it('is idempotent and does not count prints during registration', async () => {
    const product = await createProduct(
      {
        name: 'Barcode Test Product', designCode: '901', categoryId: fx.categories.Flats.id, costPrice: 100, sellingPrice: 200, mrp: 250, hsnCode: '6402', gstRate: 5,
        variants: [{ colourId: fx.colours.Black.id, sizeId: fx.sizes['UK 5'].id, openingStock: 0 }],
      },
      fx.admin,
    );
    const variant = await prisma.productVariant.findFirstOrThrow({ where: { productId: product.id } });

    const first = await registerBarcode(prisma, { id: variant.id, sku: variant.sku, barcodeValue: variant.barcodeValue, gtin: variant.gtin }, 'CODE128', fx.admin.id);
    const second = await registerBarcode(prisma, { id: variant.id, sku: variant.sku, barcodeValue: variant.barcodeValue, gtin: variant.gtin }, 'CODE128', fx.admin.id);

    expect(second.id).toBe(first.id);
    expect(await prisma.barcode.count({ where: { variantId: variant.id, format: 'CODE128' } })).toBe(1);
    const barcode = await prisma.barcode.findUniqueOrThrow({ where: { id: first.id } });
    expect(barcode.printCount).toBe(0);
    expect(barcode.lastPrintedAt).toBeNull();
  });
});