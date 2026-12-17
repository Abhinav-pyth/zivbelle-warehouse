import { Prisma } from '@prisma/client';
import { prisma } from './db';
import { ApiError } from './http';
import { applyMovement, TX_OPTIONS } from './inventory';
import { nextDocumentNumber } from './numbering';
import type { SessionUser } from './auth';

export interface PurchaseInput {
  supplierId: string;
  invoiceNumber?: string | null;
  purchaseDate?: string | null;
  notes?: string | null;
  items: { variantId?: string; sku?: string; quantity: number; unitCost: number }[];
  /** When true, also record a STOCK expense linked to this purchase. */
  recordExpense?: boolean;
  paidBy?: string | null;
  bankAccountId?: string | null;
  expenseTransactionId?: string | null;
}

export async function createPurchase(input: PurchaseInput, user: SessionUser) {
  if (!input.items?.length) throw new ApiError(422, 'Add at least one item to the purchase.', 'EMPTY_PURCHASE');
  return prisma.$transaction(async (tx) => {
    const supplier = await tx.supplier.findFirst({ where: { id: input.supplierId, deletedAt: null } });
    if (!supplier) throw new ApiError(422, 'Select a valid supplier.', 'INVALID_SUPPLIER');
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
    const totalAmount = lines.reduce((sum, l) => sum.add(l.unitCost.mul(l.quantity)), new Prisma.Decimal(0));
    const purchaseNumber = await nextDocumentNumber(tx, 'PUR');
    const purchase = await tx.purchase.create({
      data: {
        purchaseNumber,
        supplierId: supplier.id,
        invoiceNumber: input.invoiceNumber?.trim() || null,
        purchaseDate,
        notes: input.notes?.trim() || null,
        totalAmount,
        createdById: user.id,
        items: { create: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity, receivedQty: l.quantity, unitCost: l.unitCost })) },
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
    }
    if (input.recordExpense) {
      const bankAccountId = input.bankAccountId?.trim() || null;
      if (bankAccountId) {
        const bank = await tx.bankAccount.findUnique({ where: { id: bankAccountId }, select: { id: true } });
        if (!bank) throw new ApiError(422, 'Select a valid bank account.', 'INVALID_BANK_ACCOUNT');
      }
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
    return purchase;
  }, TX_OPTIONS);
}
