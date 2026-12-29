import { Prisma } from '@prisma/client';
import { prisma } from './db';
import { ApiError } from './http';
import { applyMovement, TX_OPTIONS } from './inventory';
import { nextDocumentNumber } from './numbering';
import type { SessionUser } from './auth';
import { costBreakdownTotal, costExpenseGroups, readCostBreakdown, roundMoney, type CostBreakdown } from './cost-breakdown';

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

    type Line = { variantId: string; quantity: number; unitCost: Prisma.Decimal };
    const merged = new Map<string, Line>();
    for (const item of input.items) {
      const quantity = Math.trunc(Number(item.quantity));
      const unitCost = Number(item.unitCost);
      if (!Number.isInteger(quantity) || quantity <= 0) throw new ApiError(422, 'Purchase quantity must be a positive whole number.', 'INVALID_QUANTITY');
      if (!Number.isFinite(unitCost) || unitCost < 0) throw new ApiError(422, 'Unit cost must be zero or more.', 'INVALID_COST');
      const variant = item.variantId
        ? await tx.productVariant.findUnique({ where: { id: item.variantId }, include: { product: true } })
        : await tx.productVariant.findFirst({ where: { OR: [{ sku: (item.sku ?? '').trim().toUpperCase() }, { barcodeValue: (item.sku ?? '').trim() }], deletedAt: null }, include: { product: true } });
      if (!variant) throw new ApiError(422, `Variant not found for item ${item.sku ?? item.variantId}.`, 'VARIANT_NOT_FOUND');
      if (!variant.isActive || variant.deletedAt || !variant.product.isActive || variant.product.deletedAt) {
        throw new ApiError(422, `SKU ${variant.sku} is inactive and cannot be received.`, 'VARIANT_INACTIVE');
      }
      const existing = merged.get(variant.id);
      if (existing) existing.quantity += quantity;
      else merged.set(variant.id, { variantId: variant.id, quantity, unitCost: new Prisma.Decimal(unitCost) });
    }
    const lines = [...merged.values()].sort((a, b) => a.variantId.localeCompare(b.variantId));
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
    const extraTotal = costBreakdownTotal(breakdown);
    const totalUnits = lines.reduce((sum, l) => sum + l.quantity, 0);
    const extraPerUnit = totalUnits > 0 ? extraTotal / totalUnits : 0;
    const landedUnitCost = (unitCost: Prisma.Decimal) => new Prisma.Decimal(roundMoney(Number(unitCost) + extraPerUnit));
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
    // They are not linked through purchaseId: that link belongs to the STOCK expense used for supplier payments.
    for (const group of extraExpenses) {
      await tx.expense.create({
        data: {
          category: group.category,
          description: `Purchase ${purchaseNumber} (${group.label}) from ${supplier.name}`,
          amount: group.amount,
          bankAccountId,
          spentOn: purchaseDate,
          paidBy: input.paidBy?.trim() || null,
          notes: `Extra cost from purchase ${purchaseNumber}${input.invoiceNumber?.trim() ? `, invoice ${input.invoiceNumber.trim()}` : ''}`,
          createdById: user.id,
        },
      });
    }
    return purchase;
  }, TX_OPTIONS);
}
