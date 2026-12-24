import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { buildLocationCode, formatLocation } from '@/lib/location';
import { variantInclude } from '@/lib/products';
import { updateVariant } from '@/lib/products';
import { findVariantByCode, variantPublic } from '@/lib/variant-lookup';
import { resetDatabase, seedBase, createTestProduct, type Fixture } from './helpers';

let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('rack and bin location helpers', () => {
  it('formats the exact picking location from rack, shelf and bin', () => {
    expect(formatLocation(null)).toBeNull();
    expect(formatLocation({ code: 'A1', rack: null, shelf: null, bin: null, warehouse: { code: 'WH1' } })).toBe('WH1 / A1');
    expect(formatLocation({ code: 'R1-S2-B3', rack: 'R1', shelf: 'S2', bin: 'B3', warehouse: { code: 'MAIN' } }))
      .toBe('MAIN / R1-S2-B3 · Rack R1 · Shelf S2 · Bin B3');
  });

  it('builds a location code from rack, shelf and bin', () => {
    expect(buildLocationCode(' r1 ', 's2', 'b 3')).toBe('R1-S2-B-3');
  });

  it('shows the assigned rack, shelf and bin on the SKU lookup result', async () => {
    const location = await prisma.warehouseLocation.create({
      data: { warehouseId: fx.warehouseId, code: 'R4-S1-B2', rack: 'R4', shelf: 'S1', bin: 'B2' },
    });
    const { variants } = await createTestProduct(fx, {
      designCode: '701',
      variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }],
    });
    await updateVariant(variants[0].id, { locationId: location.id }, fx.manager);

    const found = await findVariantByCode(variants[0].sku);
    const pub = variantPublic(found);
    expect(pub?.locationId).toBe(location.id);
    expect(pub?.location).toBe('WH1 / R4-S1-B2 · Rack R4 · Shelf S1 · Bin B2');

    const stored = await prisma.productVariant.findUniqueOrThrow({ where: { id: variants[0].id }, include: variantInclude });
    expect(stored.location?.rack).toBe('R4');
    expect(stored.location?.shelf).toBe('S1');
    expect(stored.location?.bin).toBe('B2');
  });
});
