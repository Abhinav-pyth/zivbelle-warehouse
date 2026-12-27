import { Prisma } from '@prisma/client';
import { prisma } from './db';
import { ApiError } from './http';
import { applyMovement, TX_OPTIONS } from './inventory';
import { nextDocumentNumber } from './numbering';
import { claimScanKey } from './scan-idempotency';
import { buildReturnReason, isReturnReasonCode } from './returns';
import type { SessionUser } from './auth';

// ---------------------------------------------------------------------------
// RETURNS
// RETURN REQUESTED -> RECEIVED -> INSPECTED -> RESTOCKED / DAMAGED / REJECTED
// Stock is added back only in processReturn(), after inspection and manager/admin approval.
// ---------------------------------------------------------------------------

export const returnInclude = {
  order: {
    select: {
      id: true, orderNumber: true, externalOrderId: true, status: true, courier: true, awbNumber: true, orderDate: true,
      channel: { select: { name: true } },
      customer: { select: { name: true, phone: true, city: true } },
    },
  },
  createdBy: { select: { id: true, name: true } },
  receivedBy: { select: { id: true, name: true } },
  inspectedBy: { select: { id: true, name: true } },
  restockedBy: { select: { id: true, name: true } },
  items: {
    include: {
      variant: {
        include: {
          product: { select: { id: true, name: true } },
          colour: { select: { name: true } },
          size: { select: { label: true } },
        },
      },
      orderItem: { select: { skuSnapshot: true, variantLabelSnapshot: true, productNameSnapshot: true } },
    },
  },
} satisfies Prisma.ReturnInclude;

export type ReturnDetail = Prisma.ReturnGetPayload<{ include: typeof returnInclude }>;

export async function createReturn(
  input: { orderId: string; reason?: string; reasonCode?: string | null; reasonNote?: string | null; items: { orderItemId: string; quantity: number }[] },
  user: SessionUser,
) {
  if (!input.items?.length) throw new ApiError(422, 'Select at least one order item to return.', 'EMPTY_RETURN');
  const reasonText = input.reason?.trim() ?? '';
  const rawReasonCode = input.reasonCode?.trim() || null;
  const reasonNote = input.reasonNote?.trim() || null;
  if (rawReasonCode && !isReturnReasonCode(rawReasonCode)) throw new ApiError(422, 'Select a valid return reason.', 'INVALID_REASON_CODE');
  const reasonCode = rawReasonCode && isReturnReasonCode(rawReasonCode) ? rawReasonCode : null;
  if (reasonNote && reasonNote.length > 300) throw new ApiError(422, 'Reason note is too long (300 characters max).', 'REASON_NOTE_TOO_LONG');
  if (!reasonCode && reasonText.length < 3) throw new ApiError(422, 'Enter a return reason.', 'REASON_REQUIRED');
  const reason = reasonCode ? buildReturnReason(reasonCode, reasonNote) : reasonText;
  if (reason.length > 500) throw new ApiError(422, 'Return reason is too long (500 characters max).', 'REASON_TOO_LONG');
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: input.orderId },
      include: { items: { include: { returnItems: { include: { return: { select: { status: true } } } } } } },
    });
    if (!order) throw new ApiError(404, 'Order not found.', 'ORDER_NOT_FOUND');
    if (!['SHIPPED', 'DELIVERED'].includes(order.status)) {
      throw new ApiError(409, 'A return can be requested only for a shipped or delivered order.', 'INVALID_ORDER_STATUS');
    }
    const seen = new Set<string>();
    const rows = input.items.map((i) => {
      const quantity = Math.trunc(Number(i.quantity));
      if (!Number.isInteger(quantity) || quantity < 1) throw new ApiError(422, 'Return quantity must be a whole number of at least 1.', 'INVALID_QUANTITY');
      if (seen.has(i.orderItemId)) throw new ApiError(422, 'Duplicate order item in return request.', 'DUPLICATE_ITEM');
      seen.add(i.orderItemId);
      const item = order.items.find((x) => x.id === i.orderItemId);
      if (!item) throw new ApiError(422, 'Return item does not belong to this order.', 'INVALID_ITEM');
      const already = item.returnItems.filter((r) => r.return.status !== 'REJECTED').reduce((s, r) => s + r.quantity, 0);
      if (already + quantity > item.quantity) {
        throw new ApiError(409, `Return quantity for ${item.skuSnapshot} exceeds the ordered quantity (ordered ${item.quantity}, already in returns ${already}).`, 'RETURN_QTY_EXCEEDED');
      }
      return { orderItemId: item.id, variantId: item.variantId, quantity };
    });
    const returnNumber = await nextDocumentNumber(tx, 'RET');
    return tx.return.create({
      data: {
        returnNumber,
        orderId: order.id,
        status: 'REQUESTED',
        reason,
        reasonCode,
        reasonNote,
        createdById: user.id,
        items: { create: rows },
      },
      include: returnInclude,
    });
  }, TX_OPTIONS);
}

export async function receiveReturnScan(returnId: string, sku: string, user: SessionUser, quantity = 1, idempotencyKey?: string | null) {
  const qty = Math.trunc(Number(quantity));
  if (!Number.isInteger(qty) || qty < 1) throw new ApiError(422, 'Quantity must be a whole number of at least 1.', 'INVALID_QUANTITY');
  return prisma.$transaction(async (tx) => {
    const ret = await tx.return.findUnique({
      where: { id: returnId },
      include: { items: { include: { variant: { select: { sku: true, barcodeValue: true } }, orderItem: { select: { skuSnapshot: true } } } } },
    });
    if (!ret) throw new ApiError(404, 'Return not found.', 'RETURN_NOT_FOUND');
    if (idempotencyKey) {
      const claimed = await claimScanKey(tx, `return-receive:${idempotencyKey}`, 'return_receive');
      if (!claimed) return tx.return.findUniqueOrThrow({ where: { id: returnId }, include: returnInclude });
    }
    if (!['REQUESTED', 'RECEIVED'].includes(ret.status)) {
      throw new ApiError(409, `Return ${ret.returnNumber} is ${ret.status}. Products can be scanned only before inspection.`, 'INVALID_RETURN_STATUS');
    }
    const s = sku.trim();
    const item = ret.items.find((i) =>
      [i.variant.sku, i.variant.barcodeValue, i.orderItem.skuSnapshot].some((x) => x === s),
    );
    if (!item) throw new ApiError(400, `Wrong product scanned: ${sku}. It is not part of return ${ret.returnNumber}.`, 'WRONG_SKU');
    if (item.receivedQty >= item.quantity) {
      throw new ApiError(409, `SKU ${item.variant.sku} is already fully received (${item.receivedQty}/${item.quantity}).`, 'ALREADY_RECEIVED');
    }
    if (item.receivedQty + qty > item.quantity) {
      throw new ApiError(409, `Quantity exceeds the return quantity. Expected ${item.quantity}, received ${item.receivedQty}.`, 'OVER_RECEIVE');
    }
    await tx.returnItem.update({ where: { id: item.id }, data: { receivedQty: { increment: qty } } });
    const items = await tx.returnItem.findMany({ where: { returnId: ret.id } });
    const allReceived = items.every((i) => i.receivedQty >= i.quantity);
    return tx.return.update({
      where: { id: ret.id },
      // Stay in REQUESTED until every item is received, so inspection cannot start on a partial return.
      data: allReceived
        ? { status: 'RECEIVED', receivedById: user.id, receivedAt: new Date() }
        : { receivedById: user.id, receivedAt: ret.receivedAt ?? new Date() },
      include: returnInclude,
    });
  }, TX_OPTIONS);
}

export async function inspectReturn(
  returnId: string,
  input: { inspectionNotes?: string | null; items: { itemId: string; condition: 'RESALABLE' | 'DAMAGED' | 'REJECTED'; inspectedQty?: number }[] },
  user: SessionUser,
) {
  return prisma.$transaction(async (tx) => {
    const ret = await tx.return.findUnique({ where: { id: returnId }, include: { items: true } });
    if (!ret) throw new ApiError(404, 'Return not found.', 'RETURN_NOT_FOUND');
    if (ret.status !== 'RECEIVED' || ret.items.some((i) => i.receivedQty < i.quantity)) {
      throw new ApiError(409, `Inspection is allowed only after all items are received. Return is ${ret.status}.`, 'INVALID_RETURN_STATUS');
    }
    const provided = new Map(input.items.map((i) => [i.itemId, i]));
    for (const item of ret.items) {
      const decision = provided.get(item.id);
      if (!decision) throw new ApiError(422, 'Give an inspection result for every returned item.', 'INSPECTION_INCOMPLETE');
      const inspectedQty = decision.inspectedQty ?? item.receivedQty;
      if (Math.trunc(inspectedQty) !== item.receivedQty) {
        throw new ApiError(422, `Inspected quantity for ${item.id} must equal the received quantity (${item.receivedQty}).`, 'INVALID_INSPECT_QTY');
      }
      if (!['RESALABLE', 'DAMAGED', 'REJECTED'].includes(decision.condition)) {
        throw new ApiError(422, 'Condition must be RESALABLE, DAMAGED or REJECTED.', 'INVALID_CONDITION');
      }
      await tx.returnItem.update({ where: { id: item.id }, data: { condition: decision.condition, inspectedQty } });
    }
    return tx.return.update({
      where: { id: ret.id },
      data: {
        status: 'INSPECTED',
        inspectionNotes: input.inspectionNotes?.trim() || null,
        inspectedById: user.id,
        inspectedAt: new Date(),
      },
      include: returnInclude,
    });
  }, TX_OPTIONS);
}

/** Approve and finish the return. RESALABLE items go back to stock; damaged/rejected items do not. */
export async function processReturn(returnId: string, user: SessionUser) {
  if (!['ADMIN', 'WAREHOUSE_MANAGER'].includes(user.role)) {
    throw new ApiError(403, 'Only an administrator or warehouse manager can approve return restocking.', 'FORBIDDEN');
  }
  return prisma.$transaction(async (tx) => {
    const ret = await tx.return.findUnique({ where: { id: returnId }, include: { items: true } });
    if (!ret) throw new ApiError(404, 'Return not found.', 'RETURN_NOT_FOUND');
    if (ret.status !== 'INSPECTED') {
      throw new ApiError(409, `Only INSPECTED returns can be approved. Return is ${ret.status}.`, 'INVALID_RETURN_STATUS');
    }
    const items = [...ret.items].sort((a, b) => a.variantId.localeCompare(b.variantId));
    let anyRestocked = false;
    let anyDamaged = false;
    for (const item of items) {
      if (!item.condition) throw new ApiError(422, 'Inspection is incomplete.', 'INSPECTION_INCOMPLETE');
      if (item.condition === 'DAMAGED') anyDamaged = true;
      const restockable = item.condition === 'RESALABLE' ? item.inspectedQty - item.restockedQty : 0;
      if (restockable > 0) {
        await applyMovement(tx, {
          variantId: item.variantId,
          type: 'RETURN',
          onHandDelta: restockable,
          reason: `Return ${ret.returnNumber} approved: resalable stock restored`,
          referenceType: 'RETURN',
          referenceId: ret.id,
          createdById: user.id,
          idempotencyKey: `RETURN:${ret.id}:${item.id}`,
        });
        await tx.returnItem.update({ where: { id: item.id }, data: { restockedQty: restockable } });
        anyRestocked = true;
      }
    }
    const status = anyRestocked ? 'RESTOCKED' : anyDamaged ? 'DAMAGED' : 'REJECTED';
    return tx.return.update({
      where: { id: ret.id },
      data: { status, restockedById: user.id, restockedAt: new Date() },
      include: returnInclude,
    });
  }, TX_OPTIONS);
}

// ---------------------------------------------------------------------------
// STOCK COUNT
// ---------------------------------------------------------------------------

export const countInclude = {
  warehouse: { select: { id: true, name: true, code: true } },
  createdBy: { select: { id: true, name: true } },
  approvedBy: { select: { id: true, name: true } },
  items: {
    orderBy: { variant: { sku: 'asc' } },
    include: {
      variant: {
        include: {
          product: { select: { id: true, name: true } },
          colour: { select: { name: true } },
          size: { select: { label: true } },
          balance: { select: { onHand: true, reserved: true } },
        },
      },
    },
  },
} satisfies Prisma.StockCountInclude;

export async function createStockCount(input: { warehouseId?: string; notes?: string | null }, user: SessionUser) {
  return prisma.$transaction(async (tx) => {
    const warehouse = input.warehouseId
      ? await tx.warehouse.findUnique({ where: { id: input.warehouseId } })
      : await tx.warehouse.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
    if (input.warehouseId && !warehouse) throw new ApiError(422, 'Select a valid warehouse.', 'INVALID_WAREHOUSE');
    if (!warehouse) throw new ApiError(500, 'No warehouse is configured.', 'NO_WAREHOUSE');
    const variants = await tx.productVariant.findMany({
      where: { deletedAt: null, isActive: true, product: { deletedAt: null, isActive: true } },
      select: { id: true, balance: { select: { onHand: true } } },
      orderBy: { sku: 'asc' },
    });
    if (variants.length === 0) throw new ApiError(409, 'Create at least one active product variant before starting a stock count.', 'NO_VARIANTS');
    const countNumber = await nextDocumentNumber(tx, 'CNT');
    return tx.stockCount.create({
      data: {
        countNumber,
        warehouseId: warehouse.id,
        status: 'DRAFT',
        notes: input.notes?.trim() || null,
        createdById: user.id,
        items: {
          createMany: {
            data: variants.map((v) => ({ variantId: v.id, systemQty: v.balance?.onHand ?? 0 })),
          },
        },
      },
      include: countInclude,
    });
  }, TX_OPTIONS);
}

async function lockCount(tx: Prisma.TransactionClient, countId: string) {
  await tx.$queryRaw`SELECT id FROM "StockCount" WHERE "id" = ${countId} FOR UPDATE`;
  const count = await tx.stockCount.findUnique({ where: { id: countId }, include: { items: true } });
  if (!count) throw new ApiError(404, 'Stock count not found.', 'COUNT_NOT_FOUND');
  return count;
}

/** Scanner stock counting: each scan adds one (or quantity) to the counted quantity. */
export async function scanStockCount(countId: string, sku: string, user: SessionUser, quantity = 1, idempotencyKey?: string | null) {
  const qty = Math.trunc(Number(quantity));
  if (!Number.isInteger(qty) || qty < 1) throw new ApiError(422, 'Quantity must be a whole number of at least 1.', 'INVALID_QUANTITY');
  return prisma.$transaction(async (tx) => {
    const count = await lockCount(tx, countId);
    const duplicate = idempotencyKey ? !(await claimScanKey(tx, `stock-count:${idempotencyKey}`, 'stock_count')) : false;
    if (!duplicate && count.status !== 'DRAFT') throw new ApiError(409, `Stock count ${count.countNumber} is ${count.status} and cannot be changed.`, 'INVALID_COUNT_STATUS');
    const s = sku.trim();
    const variant = await tx.productVariant.findFirst({
      where: { OR: [{ sku: s.toUpperCase() }, { barcodeValue: s }], deletedAt: null },
      include: { product: { select: { name: true } }, colour: { select: { name: true } }, size: { select: { label: true } } },
    });
    if (!variant) throw new ApiError(404, `No product found for SKU or barcode "${sku}".`, 'VARIANT_NOT_FOUND');
    let item = count.items.find((i) => i.variantId === variant.id);
    if (duplicate) {
      if (!item) throw new ApiError(409, 'This scan idempotency key was already used for a different item.', 'DUPLICATE_SCAN');
      return { item, variant: { id: variant.id, sku: variant.sku, name: variant.product.name, colour: variant.colour.name, size: variant.size.label }, systemQty: item.systemQty, duplicate: true };
    }
    if (!item) {
      const balance = await tx.inventoryBalance.findUnique({ where: { variantId: variant.id } });
      item = await tx.stockCountItem.create({ data: { stockCountId: count.id, variantId: variant.id, systemQty: balance?.onHand ?? 0 } });
    }
    const updated = await tx.stockCountItem.update({
      where: { id: item.id },
      data: { scannedCount: { increment: qty }, countedQty: (item.countedQty ?? 0) + qty },
    });
    return { item: updated, variant: { id: variant.id, sku: variant.sku, name: variant.product.name, colour: variant.colour.name, size: variant.size.label }, systemQty: item.systemQty };
  }, TX_OPTIONS);
}

export async function setStockCountItem(countId: string, variantId: string, countedQty: number | null) {
  if (countedQty !== null && (!Number.isInteger(countedQty) || countedQty < 0)) {
    throw new ApiError(422, 'Counted quantity must be a whole number, zero or more.', 'INVALID_QUANTITY');
  }
  return prisma.$transaction(async (tx) => {
    const count = await lockCount(tx, countId);
    if (count.status !== 'DRAFT') throw new ApiError(409, `Stock count ${count.countNumber} is ${count.status} and cannot be changed.`, 'INVALID_COUNT_STATUS');
    const item = count.items.find((i) => i.variantId === variantId);
    if (!item) throw new ApiError(404, 'This SKU is not part of the count.', 'COUNT_ITEM_NOT_FOUND');
    return tx.stockCountItem.update({ where: { id: item.id }, data: { countedQty } });
  }, TX_OPTIONS);
}

export async function submitStockCount(countId: string) {
  return prisma.$transaction(async (tx) => {
    const count = await lockCount(tx, countId);
    if (count.status !== 'DRAFT') throw new ApiError(409, `Stock count ${count.countNumber} is already ${count.status}.`, 'INVALID_COUNT_STATUS');
    const pending = count.items.filter((i) => i.countedQty === null);
    if (pending.length > 0) {
      throw new ApiError(409, `${pending.length} SKU(s) are not counted yet. Enter 0 for uncounted SKUs before submitting.`, 'COUNT_INCOMPLETE', { pending: pending.length });
    }
    return tx.stockCount.update({ where: { id: count.id }, data: { status: 'SUBMITTED', submittedAt: new Date() }, include: countInclude });
  }, TX_OPTIONS);
}

/** Delete a draft stock count. Submitted and approved counts cannot be deleted. */
export async function deleteStockCount(countId: string) {
  return prisma.$transaction(async (tx) => {
    const count = await lockCount(tx, countId);
    if (count.status !== 'DRAFT') {
      throw new ApiError(409, `Only draft stock counts can be deleted. Count ${count.countNumber} is ${count.status}.`, 'INVALID_COUNT_STATUS');
    }
    await tx.stockCount.delete({ where: { id: count.id } });
    return count;
  }, TX_OPTIONS);
}

/** Admin approval posts adjustment movements for every discrepancy, inside one transaction. */
export async function approveStockCount(countId: string, user: SessionUser) {
  if (user.role !== 'ADMIN') throw new ApiError(403, 'Only an administrator can approve a stock count.', 'FORBIDDEN');
  return prisma.$transaction(async (tx) => {
    const count = await lockCount(tx, countId);
    if (count.status !== 'SUBMITTED') throw new ApiError(409, `Only SUBMITTED counts can be approved. Count is ${count.status}.`, 'INVALID_COUNT_STATUS');
    const items = [...count.items].sort((a, b) => a.variantId.localeCompare(b.variantId));
    let adjusted = 0;
    for (const item of items) {
      const counted = item.countedQty ?? 0;
      const diff = counted - item.systemQty;
      if (diff === 0) continue;
      await applyMovement(tx, {
        variantId: item.variantId,
        type: 'STOCK_COUNT_ADJUSTMENT',
        onHandDelta: diff,
        reason: `Stock count ${count.countNumber}: system ${item.systemQty}, counted ${counted}`,
        referenceType: 'STOCK_COUNT',
        referenceId: count.id,
        createdById: user.id,
        idempotencyKey: `COUNT:${count.id}:${item.variantId}`,
      });
      adjusted += 1;
    }
    const updated = await tx.stockCount.update({
      where: { id: count.id },
      data: { status: 'APPROVED', approvedById: user.id, approvedAt: new Date() },
      include: countInclude,
    });
    return { count: updated, adjusted };
  }, TX_OPTIONS);
}
