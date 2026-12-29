import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { reconcileStockLedger } from '@/lib/stock-integrity';
import { getBackupStatus } from '@/lib/backup';
import { createTestProduct, resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;

beforeAll(() => undefined);
afterAll(async () => {
  await prisma.$disconnect();
});
beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});

describe('P0 stock ledger reconciliation', () => {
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
describe('P1 inventory ledger immutability', () => {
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
});
