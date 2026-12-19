import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { transferLocation, TX_OPTIONS } from '@/lib/inventory';
import { createTestProduct, expectApiError, getBalance, resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});

describe('inventory location transfers', () => {
  it('moves stock to a new location and writes one immutable TRANSFER movement', async () => {
    const { variants } = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 10 }] });
    const variant = variants[0];
    const destination = await prisma.warehouseLocation.create({
      data: { warehouseId: fx.warehouseId, code: 'B2', description: 'Rack B2' },
    });

    const result = await prisma.$transaction((tx) => transferLocation(tx, {
      variantId: variant.id,
      toLocationId: destination.id,
      reason: 'Move stock to B2',
      createdById: fx.admin.id,
      idempotencyKey: 'location-transfer-1',
    }), TX_OPTIONS);

    expect(result.duplicate).toBe(false);
    expect(result.movement.type).toBe('TRANSFER');
    expect(result.movement.fromLocationId).toBeNull();
    expect(result.movement.toLocationId).toBe(destination.id);
    expect(result.movement.quantity).toBe(10);
    expect(result.movement.onHandDelta).toBe(0);
    expect(result.movement.balanceOnHand).toBe(10);
    expect(result.balance.locationId).toBe(destination.id);
    const storedVariant = await prisma.productVariant.findUniqueOrThrow({ where: { id: variant.id } });
    expect(storedVariant.locationId).toBe(destination.id);
    expect(await prisma.inventoryMovement.count({ where: { variantId: variant.id, type: 'TRANSFER' } })).toBe(1);

    const duplicate = await prisma.$transaction((tx) => transferLocation(tx, {
      variantId: variant.id,
      toLocationId: destination.id,
      reason: 'Retry',
      createdById: fx.admin.id,
      idempotencyKey: 'location-transfer-1',
    }), TX_OPTIONS);
    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.movement.id).toBe(result.movement.id);
    expect(await prisma.inventoryMovement.count({ where: { variantId: variant.id } })).toBe(2);
  });

  it('rejects transfers to the current or invalid location', async () => {
    const { variants } = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 5 }] });
    const variant = variants[0];
    const destination = await prisma.warehouseLocation.create({
      data: { warehouseId: fx.warehouseId, code: 'B2', description: 'Rack B2' },
    });

    await prisma.$transaction((tx) => transferLocation(tx, {
      variantId: variant.id,
      toLocationId: destination.id,
      reason: 'First move',
      createdById: fx.admin.id,
    }), TX_OPTIONS);

    await expectApiError(() => prisma.$transaction((tx) => transferLocation(tx, {
      variantId: variant.id,
      toLocationId: destination.id,
      reason: 'Same location',
      createdById: fx.admin.id,
    }), TX_OPTIONS), 'SAME_LOCATION', 409);

    await expectApiError(() => prisma.$transaction((tx) => transferLocation(tx, {
      variantId: variant.id,
      toLocationId: 'not-a-location',
      reason: 'Bad location',
      createdById: fx.admin.id,
    }), TX_OPTIONS), 'INVALID_LOCATION', 422);
  });

  it('preserves reserved stock and on-hand quantity during a transfer', async () => {
    const { variants } = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock: 10 }] });
    const variant = variants[0];
    const destination = await prisma.warehouseLocation.create({
      data: { warehouseId: fx.warehouseId, code: 'C3', description: 'Rack C3' },
    });

    await prisma.inventoryBalance.update({ where: { variantId: variant.id }, data: { reserved: 2 } });

    const result = await prisma.$transaction((tx) => transferLocation(tx, {
      variantId: variant.id,
      toLocationId: destination.id,
      reason: 'Move reserved stock',
      createdById: fx.admin.id,
    }), TX_OPTIONS);

    const balance = await getBalance(variant.id);
    expect(balance.onHand).toBe(10);
    expect(balance.reserved).toBe(2);
    expect(balance.locationId).toBe(destination.id);
    expect(result.movement.balanceReserved).toBe(2);
    expect(result.movement.onHandDelta).toBe(0);
  });
});
