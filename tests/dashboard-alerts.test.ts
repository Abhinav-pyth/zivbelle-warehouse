import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { getDashboardData, parseDateRange } from '@/lib/dashboard';
import { createProduct } from '@/lib/products';
import { resetDatabase, seedBase } from './helpers';

let fx: Awaited<ReturnType<typeof seedBase>>;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});

describe('dashboard stock alerts', () => {
  it('counts low-stock and out-of-stock SKUs separately', async () => {
    await createProduct(
      {
        name: 'Alert Test Product', designCode: '902', categoryId: fx.categories.Flats.id, costPrice: 100, sellingPrice: 200, mrp: 250, hsnCode: '6402', gstRate: 5,
        variants: [
          { colourId: fx.colours.Black.id, sizeId: fx.sizes['UK 5'].id, openingStock: 1 },
          { colourId: fx.colours.Beige.id, sizeId: fx.sizes['UK 6'].id, openingStock: 0 },
        ],
      },
      fx.admin,
    );

    const data = await getDashboardData(parseDateRange());
    expect(data.metrics.lowStockSkus).toBe(1);
    expect(data.metrics.outOfStockSkus).toBe(1);
    expect(data.metrics.healthyStockSkus).toBe(0);
    expect(data.metrics.reorderRequiredSkus).toBe(2);
  });
});