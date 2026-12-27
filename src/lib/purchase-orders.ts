import { Prisma } from '@prisma/client';
import { prisma } from './db';
import { ApiError } from './http';
import { nextDocumentNumber } from './numbering';
import { calculateReorderPlan } from './reorder';
import { TX_OPTIONS } from './inventory';
import type { SessionUser } from './auth';

export interface DraftPurchaseOrderResult {
  id: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  itemCount: number;
  totalAmount: number;
  status: 'DRAFT';
}

export async function createDraftPurchaseOrdersFromReorder(input: {
  periodDays: 30 | 60 | 90;
  variantIds: string[];
}, user: SessionUser): Promise<DraftPurchaseOrderResult[]> {
  if (!input.variantIds.length) throw new ApiError(422, 'Select at least one recommendation.', 'EMPTY_SELECTION');
  const plan = await calculateReorderPlan({ periodDays: input.periodDays });
  const selected = plan.items.filter((item) => input.variantIds.includes(item.variantId));
  if (selected.length !== input.variantIds.length) {
    throw new ApiError(404, 'One or more selected recommendations are no longer available.', 'RECOMMENDATION_NOT_FOUND');
  }
  const invalid = selected.filter((item) => item.recommendedQuantity <= 0);
  if (invalid.length) {
    throw new ApiError(422, 'Only recommendations with a positive quantity can be ordered.', 'NO_RECOMMENDED_QUANTITY');
  }
  const missingSupplier = selected.filter((item) => !item.supplierId || !item.supplierActive);
  if (missingSupplier.length) {
    throw new ApiError(422, 'Every selected recommendation needs an active preferred supplier.', 'MISSING_SUPPLIER');
  }

  const groups = new Map<string, typeof selected>();
  for (const item of selected) {
    const key = item.supplierId!;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }

  return prisma.$transaction(async (tx) => {
    const results: DraftPurchaseOrderResult[] = [];
    for (const [supplierId, items] of groups) {
      const supplier = await tx.supplier.findFirst({ where: { id: supplierId, deletedAt: null, isActive: true } });
      if (!supplier) throw new ApiError(422, 'Select a valid supplier.', 'INVALID_SUPPLIER');

      const lines = items
        .map((item) => ({
          variantId: item.variantId,
          quantity: item.recommendedQuantity,
          unitCost: new Prisma.Decimal(item.unitCost),
        }))
        .sort((a, b) => a.variantId.localeCompare(b.variantId));

      const totalAmount = lines.reduce(
        (sum, line) => sum.add(line.unitCost.mul(line.quantity)),
        new Prisma.Decimal(0),
      );
      const poNumber = await nextDocumentNumber(tx, 'PO');
      const expectedDeliveryDate = new Date(Date.now() + supplier.leadTimeDays * 24 * 60 * 60 * 1000);
      const purchaseOrder = await tx.purchaseOrder.create({
        data: {
          poNumber,
          supplierId: supplier.id,
          status: 'DRAFT',
          totalAmount,
          expectedDeliveryDate,
          createdById: user.id,
          items: {
            create: lines.map((line) => ({
              variantId: line.variantId,
              quantity: line.quantity,
              receivedQty: 0,
              unitCost: line.unitCost,
            })),
          },
        },
        include: { items: true },
      });
      results.push({
        id: purchaseOrder.id,
        poNumber: purchaseOrder.poNumber,
        supplierId: supplier.id,
        supplierName: supplier.name,
        itemCount: purchaseOrder.items.length,
        totalAmount: Number(purchaseOrder.totalAmount),
        status: 'DRAFT',
      });
    }
    return results;
  }, TX_OPTIONS);
}

export async function approvePurchaseOrder(id: string, user: SessionUser) {
  return prisma.$transaction(async (tx) => {
    const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { items: true } });
    if (!po) throw new ApiError(404, 'Purchase order not found.', 'NOT_FOUND');
    if (po.status !== 'DRAFT') throw new ApiError(409, 'Only draft purchase orders can be approved.', 'INVALID_STATUS');
    const updated = await tx.purchaseOrder.update({
      where: { id },
      data: { status: 'APPROVED', approvedById: user.id, approvedAt: new Date() },
    });
    return updated;
  }, TX_OPTIONS);
}

export interface UpdateDraftPurchaseOrderInput {
  supplierId?: string;
  expectedDeliveryDate?: string | null;
  notes?: string | null;
  items?: { id: string; quantity: number; unitCost: number }[];
}

export async function updateDraftPurchaseOrder(id: string, input: UpdateDraftPurchaseOrderInput, _user: SessionUser) {
  return prisma.$transaction(async (tx) => {
    const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { items: true } });
    if (!po) throw new ApiError(404, 'Purchase order not found.', 'NOT_FOUND');
    if (po.status !== 'DRAFT') throw new ApiError(409, 'Only draft purchase orders can be edited.', 'INVALID_STATUS');

    const data: Prisma.PurchaseOrderUpdateInput = {};

    if (input.supplierId !== undefined && input.supplierId !== po.supplierId) {
      const supplier = await tx.supplier.findFirst({ where: { id: input.supplierId, deletedAt: null, isActive: true } });
      if (!supplier) throw new ApiError(422, 'Select a valid supplier.', 'INVALID_SUPPLIER');
      data.supplier = { connect: { id: supplier.id } };
    }

    if (input.expectedDeliveryDate !== undefined) {
      if (input.expectedDeliveryDate) {
        const date = new Date(input.expectedDeliveryDate);
        if (Number.isNaN(date.getTime())) throw new ApiError(422, 'Expected delivery date is invalid.', 'INVALID_DATE');
        data.expectedDeliveryDate = date;
      } else {
        data.expectedDeliveryDate = null;
      }
    }

    if (input.notes !== undefined) data.notes = input.notes?.trim() || null;

    if (input.items !== undefined) {
      if (!input.items.length) throw new ApiError(422, 'A purchase order needs at least one item.', 'EMPTY_ITEMS');
      const byId = new Map(po.items.map((item) => [item.id, item]));
      const seen = new Set<string>();
      let total = new Prisma.Decimal(0);
      for (const line of input.items) {
        if (seen.has(line.id)) throw new ApiError(422, 'Duplicate purchase order line.', 'DUPLICATE_ITEM');
        seen.add(line.id);
        const existing = byId.get(line.id);
        if (!existing) throw new ApiError(422, 'One or more purchase order lines are no longer on this order.', 'ITEM_NOT_FOUND');
        const quantity = Math.trunc(Number(line.quantity));
        const unitCost = Number(line.unitCost);
        if (!Number.isInteger(quantity) || quantity <= 0) throw new ApiError(422, 'Quantity must be a positive whole number.', 'INVALID_QUANTITY');
        if (!Number.isFinite(unitCost) || unitCost < 0) throw new ApiError(422, 'Unit cost must be zero or more.', 'INVALID_COST');
        total = total.add(new Prisma.Decimal(unitCost).mul(quantity));
      }
      const removed = po.items.filter((item) => !seen.has(item.id));
      if (removed.length) {
        await tx.purchaseOrderItem.deleteMany({ where: { id: { in: removed.map((item) => item.id) } } });
      }
      for (const line of input.items) {
        await tx.purchaseOrderItem.update({
          where: { id: line.id },
          data: { quantity: Math.trunc(Number(line.quantity)), unitCost: new Prisma.Decimal(Number(line.unitCost)) },
        });
      }
      data.totalAmount = total;
    }

    const updated = await tx.purchaseOrder.update({
      where: { id },
      data,
      include: { items: true, supplier: { select: { id: true, name: true } } },
    });
    return updated;
  }, TX_OPTIONS);
}

export async function deleteDraftPurchaseOrder(id: string) {
  return prisma.$transaction(async (tx) => {
    const po = await tx.purchaseOrder.findUnique({ where: { id }, select: { id: true, poNumber: true, status: true } });
    if (!po) throw new ApiError(404, 'Purchase order not found.', 'NOT_FOUND');
    if (po.status !== 'DRAFT') throw new ApiError(409, 'Only draft purchase orders can be deleted.', 'INVALID_STATUS');
    await tx.purchaseOrder.delete({ where: { id } });
    return po;
  }, TX_OPTIONS);
}

export async function cancelPurchaseOrder(id: string) {
  return prisma.$transaction(async (tx) => {
    const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { items: true } });
    if (!po) throw new ApiError(404, 'Purchase order not found.', 'NOT_FOUND');
    if (po.status === 'COMPLETED') throw new ApiError(409, 'Completed purchase orders cannot be cancelled.', 'INVALID_STATUS');
    if (po.items.some((item) => item.receivedQty > 0)) throw new ApiError(409, 'Purchase orders with received stock cannot be cancelled.', 'INVALID_STATUS');
    const updated = await tx.purchaseOrder.update({ where: { id }, data: { status: 'CANCELLED' } });
    return updated;
  }, TX_OPTIONS);
}
