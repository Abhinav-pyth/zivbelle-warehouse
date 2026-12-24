import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { createPurchase } from '@/lib/purchases';
import { deleteDraftPurchaseOrder, updateDraftPurchaseOrder } from '@/lib/purchase-orders';
import { generatePurchaseOrderPdf } from '@/lib/documents';
import { resetDatabase, seedBase, createTestProduct, type Fixture } from './helpers';

let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function makeApprovedOrder(quantity: number) {
  const product = await createTestProduct(fx, { designCode: '910', variants: [{ colour: 'Black', size: 'UK 5', openingStock: 0 }] });
  const variant = product.variants[0];
  const supplier = await prisma.supplier.create({ data: { name: 'PO Supplier', isActive: true } });
  await prisma.productVariant.update({ where: { id: variant.id }, data: { preferredSupplierId: supplier.id } });
  const po = await prisma.purchaseOrder.create({
    data: {
      poNumber: 'PO-TEST-1',
      supplierId: supplier.id,
      status: 'APPROVED',
      totalAmount: quantity * 10,
      createdById: fx.admin.id,
      items: { create: [{ variantId: variant.id, quantity, receivedQty: 0, unitCost: 10 }] },
    },
    include: { items: true },
  });
  return { variant, supplier, po };
}

describe('purchase order receipts', () => {
  it('records partial receipts and completes when all units are received', async () => {
    const { variant, supplier, po } = await makeApprovedOrder(10);

    await createPurchase(
      { supplierId: supplier.id, purchaseOrderId: po.id, items: [{ variantId: variant.id, quantity: 4, unitCost: 10 }] },
      fx.admin,
    );

    let updated = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id }, include: { items: true } });
    expect(updated.status).toBe('PARTIALLY_RECEIVED');
    expect(updated.items[0].receivedQty).toBe(4);

    await createPurchase(
      { supplierId: supplier.id, purchaseOrderId: po.id, items: [{ variantId: variant.id, quantity: 6, unitCost: 10 }] },
      fx.admin,
    );

    updated = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id }, include: { items: true } });
    expect(updated.status).toBe('COMPLETED');
    expect(updated.items[0].receivedQty).toBe(10);

    const balance = await prisma.inventoryBalance.findUniqueOrThrow({ where: { variantId: variant.id } });
    expect(balance.onHand).toBe(10);
  });

  it('rejects over-receipt without changing the purchase order or stock', async () => {
    const { variant, supplier, po } = await makeApprovedOrder(10);
    const balanceBefore = await prisma.inventoryBalance.findUniqueOrThrow({ where: { variantId: variant.id } });

    await expect(
      createPurchase(
        { supplierId: supplier.id, purchaseOrderId: po.id, items: [{ variantId: variant.id, quantity: 11, unitCost: 10 }] },
        fx.admin,
      ),
    ).rejects.toThrow();

    const updated = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id }, include: { items: true } });
    expect(updated.status).toBe('APPROVED');
    expect(updated.items[0].receivedQty).toBe(0);

    const balanceAfter = await prisma.inventoryBalance.findUniqueOrThrow({ where: { variantId: variant.id } });
    expect(balanceAfter.onHand).toBe(balanceBefore.onHand);
    expect(await prisma.purchase.count({ where: { purchaseOrderId: po.id } })).toBe(0);
  });

  it('updates a draft purchase order and recalculates the total', async () => {
    const product = await createTestProduct(fx, { designCode: '911', variants: [{ colour: 'Black', size: 'UK 5', openingStock: 0 }] });
    const variant = product.variants[0];
    const supplier = await prisma.supplier.create({ data: { name: 'Draft Supplier', isActive: true } });
    const po = await prisma.purchaseOrder.create({
      data: {
        poNumber: 'PO-DRAFT-1',
        supplierId: supplier.id,
        status: 'DRAFT',
        totalAmount: 100,
        createdById: fx.admin.id,
        items: { create: [{ variantId: variant.id, quantity: 10, receivedQty: 0, unitCost: 10 }] },
      },
      include: { items: true },
    });

    const updated = await updateDraftPurchaseOrder(
      po.id,
      {
        expectedDeliveryDate: '2027-01-05',
        notes: 'Deliver to warehouse',
        items: [{ id: po.items[0].id, quantity: 12, unitCost: 15 }],
      },
      fx.admin,
    );
    expect(updated.items[0].quantity).toBe(12);
    expect(Number(updated.items[0].unitCost)).toBe(15);
    expect(Number(updated.totalAmount)).toBe(180);
    expect(updated.notes).toBe('Deliver to warehouse');
    expect(updated.expectedDeliveryDate?.toISOString().slice(0, 10)).toBe('2027-01-05');

    await expect(
      updateDraftPurchaseOrder(po.id, { items: [{ id: po.items[0].id, quantity: 0, unitCost: 15 }] }, fx.admin),
    ).rejects.toThrow();
    await expect(
      updateDraftPurchaseOrder(po.id, { items: [{ id: 'missing-item', quantity: 1, unitCost: 1 }] }, fx.admin),
    ).rejects.toThrow();
  });

  it('rejects edits and deletes for non-draft purchase orders, and deletes drafts', async () => {
    const { po: approved } = await makeApprovedOrder(5);
    await expect(
      updateDraftPurchaseOrder(approved.id, { notes: 'Changed' }, fx.admin),
    ).rejects.toThrow();
    await expect(deleteDraftPurchaseOrder(approved.id)).rejects.toThrow();

    const product = await createTestProduct(fx, { designCode: '912', variants: [{ colour: 'Black', size: 'UK 5', openingStock: 0 }] });
    const supplier = await prisma.supplier.create({ data: { name: 'Delete Supplier', isActive: true } });
    const draft = await prisma.purchaseOrder.create({
      data: {
        poNumber: 'PO-DRAFT-2',
        supplierId: supplier.id,
        status: 'DRAFT',
        totalAmount: 50,
        createdById: fx.admin.id,
        items: { create: [{ variantId: product.variants[0].id, quantity: 5, receivedQty: 0, unitCost: 10 }] },
      },
    });
    const deleted = await deleteDraftPurchaseOrder(draft.id);
    expect(deleted.poNumber).toBe('PO-DRAFT-2');
    expect(await prisma.purchaseOrder.findUnique({ where: { id: draft.id } })).toBeNull();
    expect(await prisma.purchaseOrderItem.count({ where: { purchaseOrderId: draft.id } })).toBe(0);
  });

  it('generates a supplier PDF for a purchase order', async () => {
    const { po } = await makeApprovedOrder(10);
    const full = await prisma.purchaseOrder.findUniqueOrThrow({
      where: { id: po.id },
      include: {
        supplier: true,
        createdBy: { select: { name: true } },
        approvedBy: { select: { name: true } },
        items: { include: { variant: { include: { product: true, colour: true, size: true } } } },
      },
    });
    const pdf = await generatePurchaseOrderPdf(full, { name: 'ZIVBELLE LIFESTYLE PRIVATE LIMITED', gstin: '23AADCZ1104E1ZZ' });
    expect(Buffer.from(pdf).subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1000);
  });

  it('serialises concurrent receipts so the second cannot over-receive', async () => {
    const { variant, supplier, po } = await makeApprovedOrder(10);

    const results = await Promise.allSettled([
      createPurchase({ supplierId: supplier.id, purchaseOrderId: po.id, items: [{ variantId: variant.id, quantity: 6, unitCost: 10 }] }, fx.admin),
      createPurchase({ supplierId: supplier.id, purchaseOrderId: po.id, items: [{ variantId: variant.id, quantity: 6, unitCost: 10 }] }, fx.admin),
    ]);

    const successes = results.filter((result) => result.status === 'fulfilled');
    const failures = results.filter((result) => result.status === 'rejected');
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);

    const updated = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id }, include: { items: true } });
    expect(updated.items[0].receivedQty).toBe(6);
    expect(await prisma.purchase.count({ where: { purchaseOrderId: po.id } })).toBe(1);
  });
});
