import { Prisma } from '@prisma/client';
import { prisma } from './db';
import { ApiError } from './http';
import { applyMovement, TX_OPTIONS } from './inventory';
import { nextDocumentNumber } from './numbering';
import type { SessionUser } from './auth';
import {
  COST_COMPONENTS,
  costBreakdownTotal,
  costExpenseGroups,
  landedCost,
  readCostBreakdown,
  roundMoney,
  type CostBreakdown,
  type CostComponentKey,
} from './cost-breakdown';

type Tx = Prisma.TransactionClient;

export type PurchaseInput = {
  supplierId: string;
  invoiceNumber?: string | null;
  purchaseDate?: string | null;
  notes?: string | null;
  items: { variantId?: string; sku?: string; quantity: number; unitCost: number }[];
  /** When true, also record a STOCK expense linked to this purchase. */
  recordExpense?: boolean;
  /** Links this receipt to a purchase order and updates its received quantities. */
  purchaseOrderId?: string | null;
  paidBy?: string | null;
  bankAccountId?: string | null;
  expenseTransactionId?: string | null;
} & Partial<CostBreakdown>;

export type PurchaseUpdateInput = {
  supplierId?: string;
  invoiceNumber?: string | null;
  purchaseDate?: string | null;
  notes?: string | null;
  items?: { variantId?: string; sku?: string; quantity: number; unitCost: number }[];
  paidBy?: string | null;
  bankAccountId?: string | null;
} & Partial<CostBreakdown>;

type ResolvedLine = { variantId: string; quantity: number; unitCost: Prisma.Decimal };

/** Resolves SKU or variant IDs into merged purchase lines sorted by variant ID. */
async function resolvePurchaseLines(
  tx: Tx,
  items: { variantId?: string; sku?: string; quantity: number; unitCost: number }[],
  knownVariants: Set<string>,
): Promise<ResolvedLine[]> {
  const merged = new Map<string, ResolvedLine>();
  for (const item of items) {
    const quantity = Math.trunc(Number(item.quantity));
    const unitCost = Number(item.unitCost);
    if (!Number.isInteger(quantity) || quantity <= 0) throw new ApiError(422, 'Purchase quantity must be a positive whole number.', 'INVALID_QUANTITY');
    if (!Number.isFinite(unitCost) || unitCost < 0) throw new ApiError(422, 'Unit cost must be zero or more.', 'INVALID_COST');
    const variant = item.variantId
      ? await tx.productVariant.findUnique({ where: { id: item.variantId }, include: { product: true } })
      : await tx.productVariant.findFirst({ where: { OR: [{ sku: (item.sku ?? '').trim().toUpperCase() }, { barcodeValue: (item.sku ?? '').trim() }], deletedAt: null }, include: { product: true } });
    if (!variant) throw new ApiError(422, `Variant not found for item ${item.sku ?? item.variantId}.`, 'VARIANT_NOT_FOUND');
    const inactive = !variant.isActive || variant.deletedAt || !variant.product.isActive || variant.product.deletedAt;
    // An existing line may keep its variant even if the variant was disabled later.
    if (inactive && !knownVariants.has(variant.id)) {
      throw new ApiError(422, `SKU ${variant.sku} is inactive and cannot be received.`, 'VARIANT_INACTIVE');
    }
    const existing = merged.get(variant.id);
    if (existing) existing.quantity += quantity;
    else merged.set(variant.id, { variantId: variant.id, quantity, unitCost: new Prisma.Decimal(unitCost) });
  }
  return [...merged.values()].sort((a, b) => a.variantId.localeCompare(b.variantId));
}

/** Splits the extra cost across all units and returns the landed unit cost calculator. */
function landedCostFor(breakdown: CostBreakdown, totalUnits: number) {
  const extraPerUnit = totalUnits > 0 ? costBreakdownTotal(breakdown) / totalUnits : 0;
  return (unitCost: Prisma.Decimal) => new Prisma.Decimal(roundMoney(Number(unitCost) + extraPerUnit));
}

function extraExpenseText(purchaseNumber: string, invoiceNumber: string | null) {
  return `Extra cost from purchase ${purchaseNumber}${invoiceNumber ? `, invoice ${invoiceNumber}` : ''}`;
}

/**
 * Keeps the automatic extra cost expenses in sync with a purchase breakdown.
 * Existing linked expenses are updated, missing groups are created, and groups that became zero are removed.
 */
async function syncExtraExpenses(
  tx: Tx,
  purchase: { id: string; purchaseNumber: string; supplierName: string; purchaseDate: Date; invoiceNumber: string | null },
  breakdown: CostBreakdown,
  existing: { id: string; category: string }[],
  options: { createdById: string; bankAccountId?: string | null; paidBy?: string | null },
) {
  const groups = costExpenseGroups(breakdown);
  const remaining = new Map(existing.map((expense) => [expense.category, expense]));
  const notes = extraExpenseText(purchase.purchaseNumber, purchase.invoiceNumber);
  for (const group of groups) {
    const found = remaining.get(group.category);
    const description = `Purchase ${purchase.purchaseNumber} (${group.label}) from ${purchase.supplierName}`;
    if (found) {
      remaining.delete(group.category);
      await tx.expense.update({
        where: { id: found.id },
        data: {
          amount: new Prisma.Decimal(group.amount),
          description,
          notes,
          spentOn: purchase.purchaseDate,
          ...(options.bankAccountId !== undefined ? { bankAccountId: options.bankAccountId || null } : {}),
          ...(options.paidBy !== undefined ? { paidBy: options.paidBy?.trim() || null } : {}),
        },
      });
    } else {
      await tx.expense.create({
        data: {
          category: group.category,
          description,
          amount: new Prisma.Decimal(group.amount),
          extraPurchaseId: purchase.id,
          bankAccountId: options.bankAccountId || null,
          spentOn: purchase.purchaseDate,
          paidBy: options.paidBy?.trim() || null,
          notes,
          createdById: options.createdById,
        },
      });
    }
  }
  if (remaining.size > 0) {
    await tx.expense.deleteMany({ where: { id: { in: [...remaining.values()].map((expense) => expense.id) } } });
  }
}

/** Sets a variant actual cost from its latest active purchase, or from the product actual cost when none exists. */
async function syncVariantActualCost(tx: Tx, variantId: string) {
  const variant = await tx.productVariant.findUnique({ where: { id: variantId }, include: { product: true } });
  if (!variant) return;
  const items = await tx.purchaseItem.findMany({
    where: { variantId, purchase: { cancelledAt: null } },
    include: { purchase: { select: { purchaseDate: true, createdAt: true } } },
  });
  items.sort((a, b) =>
    b.purchase.purchaseDate.getTime() - a.purchase.purchaseDate.getTime()
    || b.purchase.createdAt.getTime() - a.purchase.createdAt.getTime());
  const latest = items[0];
  const next = latest
    ? Number(latest.landedUnitCost ?? latest.unitCost)
    : landedCost(Number(variant.product.costPrice), variant.product);
  await tx.productVariant.update({ where: { id: variantId }, data: { costPrice: new Prisma.Decimal(roundMoney(next)) } });
}

/** Sets the purchase order status from its received quantities. */
async function refreshPurchaseOrderStatus(tx: Tx, purchaseOrderId: string) {
  const po = await tx.purchaseOrder.findUnique({ where: { id: purchaseOrderId }, include: { items: true } });
  if (!po) return;
  const allReceived = po.items.length > 0 && po.items.every((item) => item.receivedQty >= item.quantity);
  const anyReceived = po.items.some((item) => item.receivedQty > 0);
  const status = allReceived ? 'COMPLETED' : anyReceived ? 'PARTIALLY_RECEIVED' : 'APPROVED';
  await tx.purchaseOrder.update({ where: { id: po.id }, data: { status } });
}

export async function createPurchase(input: PurchaseInput, user: SessionUser) {
  if (!input.items?.length) throw new ApiError(422, 'Add at least one item to the purchase.', 'EMPTY_PURCHASE');
  return prisma.$transaction(async (tx) => {
    const supplier = await tx.supplier.findFirst({ where: { id: input.supplierId, deletedAt: null } });
    if (!supplier) throw new ApiError(422, 'Select a valid supplier.', 'INVALID_SUPPLIER');

    let purchaseOrder = null;
    if (input.purchaseOrderId) {
      purchaseOrder = await tx.purchaseOrder.findUnique({ where: { id: input.purchaseOrderId }, include: { items: true } });
      if (!purchaseOrder) throw new ApiError(404, 'Purchase order not found.', 'PO_NOT_FOUND');
      // Lock the order and its lines before validating or changing received quantities.
      purchaseOrder = await tx.purchaseOrder.findUnique({ where: { id: purchaseOrder.id }, include: { items: true } });
      if (!purchaseOrder) throw new ApiError(404, 'Purchase order not found.', 'PO_NOT_FOUND');
      if (!['APPROVED', 'PARTIALLY_RECEIVED'].includes(purchaseOrder.status)) {
        throw new ApiError(409, 'Only approved purchase orders can be received.', 'INVALID_PO_STATUS');
      }
      if (purchaseOrder.supplierId !== supplier.id) {
        throw new ApiError(422, 'The purchase order belongs to a different supplier.', 'PO_SUPPLIER_MISMATCH');
      }
    }
    const purchaseDate = input.purchaseDate ? new Date(input.purchaseDate) : new Date();
    if (Number.isNaN(purchaseDate.getTime())) throw new ApiError(422, 'Purchase date is invalid.', 'INVALID_DATE');

    const lines = await resolvePurchaseLines(tx, input.items, new Set());
    if (purchaseOrder) {
      for (const line of lines) {
        const poItem = purchaseOrder.items.find((item) => item.variantId === line.variantId);
        if (!poItem) throw new ApiError(422, `Variant ${line.variantId} is not on purchase order ${purchaseOrder.poNumber}.`, 'PO_ITEM_MISSING');
        const remaining = poItem.quantity - poItem.receivedQty;
        if (line.quantity > remaining) throw new ApiError(422, `Received quantity exceeds the remaining quantity for purchase order ${purchaseOrder.poNumber}.`, 'PO_OVER_RECEIPT');
      }
    }
    const totalAmount = lines.reduce((sum, l) => sum.add(l.unitCost.mul(l.quantity)), new Prisma.Decimal(0));
    const breakdown = readCostBreakdown(input);
    const totalUnits = lines.reduce((sum, l) => sum + l.quantity, 0);
    const landedUnitCost = landedCostFor(breakdown, totalUnits);
    const purchaseNumber = await nextDocumentNumber(tx, 'PUR');
    const purchase = await tx.purchase.create({
      data: {
        purchaseNumber,
        supplierId: supplier.id,
        purchaseOrderId: purchaseOrder?.id ?? null,
        invoiceNumber: input.invoiceNumber?.trim() || null,
        purchaseDate,
        notes: input.notes?.trim() || null,
        totalAmount,
        ...breakdown,
        createdById: user.id,
        items: { create: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity, receivedQty: l.quantity, unitCost: l.unitCost, landedUnitCost: landedUnitCost(l.unitCost) })) },
      },
      include: { items: { include: { variant: { select: { sku: true } } } }, supplier: true, createdBy: { select: { name: true } } },
    });
    for (const line of lines) {
      await applyMovement(tx, {
        variantId: line.variantId,
        type: 'STOCK_IN',
        onHandDelta: line.quantity,
        reason: `Purchase ${purchaseNumber} received${input.invoiceNumber ? `, invoice ${input.invoiceNumber}` : ''}`,
        referenceType: 'PURCHASE',
        referenceId: purchase.id,
        notes: `Supplier: ${supplier.name}`,
        createdById: user.id,
        idempotencyKey: `PURCHASE:${purchase.id}:${line.variantId}`,
      });
      // The basic cost plus the purchase cost breakdown becomes the variant actual cost.
      await tx.productVariant.update({ where: { id: line.variantId }, data: { costPrice: landedUnitCost(line.unitCost) } });
    }
    if (purchaseOrder) {
      const increments = new Map(lines.map((line) => [line.variantId, line.quantity]));
      for (const line of lines) {
        const poItem = purchaseOrder.items.find((item) => item.variantId === line.variantId)!;
        await tx.purchaseOrderItem.update({
          where: { id: poItem.id },
          data: { receivedQty: { increment: line.quantity } },
        });
      }
      const updatedItems = purchaseOrder.items.map((item) => ({
        ...item,
        receivedQty: item.receivedQty + (increments.get(item.variantId) ?? 0),
      }));
      const allReceived = updatedItems.every((item) => item.receivedQty >= item.quantity);
      await tx.purchaseOrder.update({
        where: { id: purchaseOrder.id },
        data: { status: allReceived ? 'COMPLETED' : 'PARTIALLY_RECEIVED' },
      });
    }

    const extraExpenses = costExpenseGroups(breakdown);
    const bankAccountId = input.bankAccountId?.trim() || null;
    if (bankAccountId && (input.recordExpense || extraExpenses.length > 0)) {
      const bank = await tx.bankAccount.findUnique({ where: { id: bankAccountId }, select: { id: true } });
      if (!bank) throw new ApiError(422, 'Select a valid bank account.', 'INVALID_BANK_ACCOUNT');
    }
    if (input.recordExpense) {
      await tx.expense.create({
        data: {
          category: 'STOCK',
          description: `Stock purchase ${purchaseNumber} from ${supplier.name}`,
          amount: totalAmount,
          transactionId: input.expenseTransactionId?.trim() || null,
          bankAccountId,
          purchaseId: purchase.id,
          spentOn: purchaseDate,
          paidBy: input.paidBy?.trim() || null,
          notes: `Linked to purchase ${purchaseNumber}${input.invoiceNumber?.trim() ? `, invoice ${input.invoiceNumber.trim()}` : ''}`,
          createdById: user.id,
        },
      });
    }
    // Extra purchase costs always become Accounts expenses so spending totals match.
    // They link through extraPurchaseId: purchaseId belongs to the STOCK expense used for supplier payments.
    for (const group of extraExpenses) {
      await tx.expense.create({
        data: {
          category: group.category,
          description: `Purchase ${purchaseNumber} (${group.label}) from ${supplier.name}`,
          amount: group.amount,
          extraPurchaseId: purchase.id,
          bankAccountId,
          spentOn: purchaseDate,
          paidBy: input.paidBy?.trim() || null,
          notes: extraExpenseText(purchaseNumber, input.invoiceNumber?.trim() || null),
          createdById: user.id,
        },
      });
    }
    return purchase;
  }, TX_OPTIONS);
}

/**
 * Edits a received purchase. Quantity changes write ledger adjustment movements,
 * landed costs and variant actual costs are recalculated, and linked expenses stay in sync.
 */
export async function updatePurchase(id: string, input: PurchaseUpdateInput, user: SessionUser) {
  return prisma.$transaction(async (tx) => {
    const purchase = await tx.purchase.findUnique({
      where: { id },
      include: {
        items: true,
        supplier: { select: { id: true, name: true } },
        expense: true,
        extraExpenses: { select: { id: true, category: true } },
        purchaseOrder: { include: { items: true } },
      },
    });
    if (!purchase) throw new ApiError(404, 'Purchase not found.', 'PURCHASE_NOT_FOUND');
    if (purchase.cancelledAt) throw new ApiError(409, `Purchase ${purchase.purchaseNumber} is cancelled and cannot be edited.`, 'PURCHASE_CANCELLED');

    let supplierId = purchase.supplierId;
    let supplierName = purchase.supplier.name;
    if (input.supplierId !== undefined && input.supplierId !== purchase.supplierId) {
      const supplier = await tx.supplier.findFirst({ where: { id: input.supplierId, deletedAt: null } });
      if (!supplier) throw new ApiError(422, 'Select a valid supplier.', 'INVALID_SUPPLIER');
      supplierId = supplier.id;
      supplierName = supplier.name;
    }

    let purchaseDate = purchase.purchaseDate;
    if (input.purchaseDate !== undefined) {
      purchaseDate = input.purchaseDate ? new Date(input.purchaseDate) : new Date();
      if (Number.isNaN(purchaseDate.getTime())) throw new ApiError(422, 'Purchase date is invalid.', 'INVALID_DATE');
    }
    const invoiceNumber = input.invoiceNumber !== undefined ? input.invoiceNumber?.trim() || null : purchase.invoiceNumber;
    const notes = input.notes !== undefined ? input.notes?.trim() || null : purchase.notes;

    const providedBreakdown: Partial<Record<CostComponentKey, unknown>> = {};
    for (const { key } of COST_COMPONENTS) {
      if (input[key] !== undefined) providedBreakdown[key] = input[key];
    }
    const breakdown = readCostBreakdown({ ...readCostBreakdown(purchase), ...providedBreakdown });

    if (input.bankAccountId) {
      const bank = await tx.bankAccount.findUnique({ where: { id: input.bankAccountId }, select: { id: true } });
      if (!bank) throw new ApiError(422, 'Select a valid bank account.', 'INVALID_BANK_ACCOUNT');
    }

    const oldQtyByVariant = new Map(purchase.items.map((item) => [item.variantId, item.quantity]));
    const lines = input.items !== undefined
      ? await resolvePurchaseLines(tx, input.items, new Set(oldQtyByVariant.keys()))
      : purchase.items
        .map((item) => ({ variantId: item.variantId, quantity: item.quantity, unitCost: new Prisma.Decimal(item.unitCost) }))
        .sort((a, b) => a.variantId.localeCompare(b.variantId));
    if (lines.length === 0) throw new ApiError(422, 'Add at least one item to the purchase.', 'EMPTY_PURCHASE');
    const newQtyByVariant = new Map(lines.map((line) => [line.variantId, line.quantity]));

    if (purchase.purchaseOrder) {
      const po = purchase.purchaseOrder;
      for (const line of lines) {
        const poItem = po.items.find((item) => item.variantId === line.variantId);
        if (!poItem) throw new ApiError(422, `Variant ${line.variantId} is not on purchase order ${po.poNumber}.`, 'PO_ITEM_MISSING');
        const oldQty = oldQtyByVariant.get(line.variantId) ?? 0;
        const nextReceived = poItem.receivedQty - oldQty + line.quantity;
        if (nextReceived > poItem.quantity) {
          throw new ApiError(422, `Received quantity exceeds the ordered quantity for purchase order ${po.poNumber}.`, 'PO_OVER_RECEIPT');
        }
      }
    }

    const totalAmount = lines.reduce((sum, line) => sum.add(line.unitCost.mul(line.quantity)), new Prisma.Decimal(0));
    const newTotal = roundMoney(Number(totalAmount));
    const oldTotal = roundMoney(Number(purchase.totalAmount));
    if (purchase.expense) {
      const recorded = roundMoney(Number(purchase.expense.amount));
      const wasFullBill = Math.abs(recorded - oldTotal) < 0.005;
      if (!wasFullBill && recorded > newTotal + 0.005) {
        throw new ApiError(422, `New total (Rs. ${newTotal.toFixed(2)}) is lower than the payment already recorded for this purchase (Rs. ${recorded.toFixed(2)}).`, 'PAYMENT_EXCEEDS_TOTAL');
      }
    }

    // Apply quantity changes as ledger adjustment movements. Original movements stay unchanged.
    const affected = [...new Set([...oldQtyByVariant.keys(), ...newQtyByVariant.keys()])].sort();
    for (const variantId of affected) {
      const oldQty = oldQtyByVariant.get(variantId) ?? 0;
      const newQty = newQtyByVariant.get(variantId) ?? 0;
      const delta = newQty - oldQty;
      if (delta === 0) continue;
      await applyMovement(tx, {
        variantId,
        type: 'PURCHASE_ADJUSTMENT',
        onHandDelta: delta,
        reason: `Purchase ${purchase.purchaseNumber} edited: quantity ${oldQty} to ${newQty}`,
        referenceType: 'PURCHASE',
        referenceId: purchase.id,
        notes: delta > 0 ? 'Extra units added by purchase edit' : 'Units removed by purchase edit',
        createdById: user.id,
      });
    }

    const totalUnits = lines.reduce((sum, line) => sum + line.quantity, 0);
    const landedUnitCost = landedCostFor(breakdown, totalUnits);
    const lineByVariant = new Map(lines.map((line) => [line.variantId, line]));

    await tx.purchase.update({
      where: { id: purchase.id },
      data: {
        supplierId,
        invoiceNumber,
        purchaseDate,
        notes,
        totalAmount,
        ...breakdown,
      },
    });

    const pendingNew = new Map(lineByVariant);
    for (const item of purchase.items) {
      const line = lineByVariant.get(item.variantId);
      if (!line) {
        await tx.purchaseItem.delete({ where: { id: item.id } });
        continue;
      }
      pendingNew.delete(item.variantId);
      await tx.purchaseItem.update({
        where: { id: item.id },
        data: {
          quantity: line.quantity,
          receivedQty: line.quantity,
          unitCost: line.unitCost,
          landedUnitCost: landedUnitCost(line.unitCost),
        },
      });
    }
    for (const line of pendingNew.values()) {
      await tx.purchaseItem.create({
        data: {
          purchaseId: purchase.id,
          variantId: line.variantId,
          quantity: line.quantity,
          receivedQty: line.quantity,
          unitCost: line.unitCost,
          landedUnitCost: landedUnitCost(line.unitCost),
        },
      });
    }

    if (purchase.purchaseOrder) {
      const po = purchase.purchaseOrder;
      for (const poItem of po.items) {
        const oldQty = oldQtyByVariant.get(poItem.variantId) ?? 0;
        const newQty = newQtyByVariant.get(poItem.variantId) ?? 0;
        if (newQty !== oldQty) {
          await tx.purchaseOrderItem.update({ where: { id: poItem.id }, data: { receivedQty: { increment: newQty - oldQty } } });
        }
      }
      await refreshPurchaseOrderStatus(tx, po.id);
    }

    for (const variantId of affected) await syncVariantActualCost(tx, variantId);

    await syncExtraExpenses(
      tx,
      { id: purchase.id, purchaseNumber: purchase.purchaseNumber, supplierName, purchaseDate, invoiceNumber },
      breakdown,
      purchase.extraExpenses,
      { createdById: user.id, bankAccountId: input.bankAccountId, paidBy: input.paidBy },
    );

    // Keep the linked STOCK expense in step with the new goods total and text.
    if (purchase.expense) {
      const recorded = roundMoney(Number(purchase.expense.amount));
      const wasFullBill = Math.abs(recorded - oldTotal) < 0.005;
      await tx.expense.update({
        where: { id: purchase.expense.id },
        data: {
          amount: wasFullBill ? newTotal : recorded,
          description: `Stock purchase ${purchase.purchaseNumber} from ${supplierName}`,
          notes: `Linked to purchase ${purchase.purchaseNumber}${invoiceNumber ? `, invoice ${invoiceNumber}` : ''}`,
          spentOn: purchaseDate,
          ...(input.bankAccountId !== undefined ? { bankAccountId: input.bankAccountId || null } : {}),
          ...(input.paidBy !== undefined ? { paidBy: input.paidBy?.trim() || null } : {}),
        },
      });
    }

    return tx.purchase.findUniqueOrThrow({
      where: { id: purchase.id },
      include: {
        items: { include: { variant: { select: { sku: true } } } },
        supplier: true,
        createdBy: { select: { name: true } },
        extraExpenses: { select: { id: true, category: true, amount: true } },
      },
    });
  }, TX_OPTIONS);
}

/**
 * Cancels a received purchase: takes its stock back out through the ledger,
 * marks the purchase cancelled, restores variant actual costs and removes its linked expenses.
 */
export async function cancelPurchase(id: string, input: { reason?: string | null }, user: SessionUser) {
  const reason = input.reason?.trim() ?? '';
  if (reason.length < 3) throw new ApiError(422, 'Enter a reason to cancel the purchase.', 'REASON_REQUIRED');
  return prisma.$transaction(async (tx) => {
    const purchase = await tx.purchase.findUnique({
      where: { id },
      include: {
        items: true,
        expense: true,
        extraExpenses: { select: { id: true } },
        purchaseOrder: { include: { items: true } },
      },
    });
    if (!purchase) throw new ApiError(404, 'Purchase not found.', 'PURCHASE_NOT_FOUND');
    if (purchase.cancelledAt) throw new ApiError(409, `Purchase ${purchase.purchaseNumber} is already cancelled.`, 'ALREADY_CANCELLED');

    const items = [...purchase.items].sort((a, b) => a.variantId.localeCompare(b.variantId));
    for (const item of items) {
      if (item.receivedQty <= 0) continue;
      await applyMovement(tx, {
        variantId: item.variantId,
        type: 'PURCHASE_ADJUSTMENT',
        onHandDelta: -item.receivedQty,
        reason: `Purchase ${purchase.purchaseNumber} cancelled: ${reason}`,
        referenceType: 'PURCHASE_CANCELLATION',
        referenceId: purchase.id,
        notes: 'Stock taken out by purchase cancellation',
        createdById: user.id,
      });
    }

    await tx.purchase.update({
      where: { id: purchase.id },
      data: { cancelledAt: new Date(), cancelledById: user.id, cancelReason: reason },
    });

    if (purchase.purchaseOrder) {
      const po = purchase.purchaseOrder;
      for (const item of items) {
        const poItem = po.items.find((line) => line.variantId === item.variantId);
        if (poItem) {
          await tx.purchaseOrderItem.update({
            where: { id: poItem.id },
            data: { receivedQty: Math.max(0, poItem.receivedQty - item.receivedQty) },
          });
        }
      }
      await refreshPurchaseOrderStatus(tx, po.id);
    }

    for (const item of items) await syncVariantActualCost(tx, item.variantId);

    // Remove the automatic extra cost expenses and the linked STOCK expense of this cancelled purchase.
    if (purchase.extraExpenses.length > 0) {
      await tx.expense.deleteMany({ where: { id: { in: purchase.extraExpenses.map((expense) => expense.id) } } });
    }
    if (purchase.expense) await tx.expense.delete({ where: { id: purchase.expense.id } });

    return tx.purchase.findUniqueOrThrow({
      where: { id: purchase.id },
      include: {
        items: { include: { variant: { select: { sku: true } } } },
        supplier: true,
        createdBy: { select: { name: true } },
        extraExpenses: { select: { id: true, category: true, amount: true } },
      },
    });
  }, TX_OPTIONS);
}
