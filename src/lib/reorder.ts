import { prisma } from './db';

export type ReorderPeriod = 30 | 60 | 90;
export type ReorderPriority = 'critical' | 'high' | 'medium' | 'low' | 'none';
export type ReorderConfidence = 'high' | 'low';

export interface ReorderFilters {
  periodDays?: ReorderPeriod;
  now?: Date;
  supplierId?: string;
  manufacturerId?: string;
  categoryId?: string;
  colourId?: string;
  sizeId?: string;
  search?: string;
  includeDisabled?: boolean;
}

export interface ReorderRecommendation {
  variantId: string;
  productId: string;
  sku: string;
  barcode: string;
  productName: string;
  designCode: string;
  categoryId: string;
  categoryName: string;
  colour: string;
  size: string;
  supplierId: string | null;
  supplierName: string | null;
  supplierActive: boolean;
  physicalStock: number;
  reservedStock: number;
  availableStock: number;
  incomingStock: number;
  onOrderStock: number;
  inventoryPosition: number;
  periodDays: number;
  grossUnitsSold: number;
  returnedUnits: number;
  netUnitsSold: number;
  averageDailyDemand: number;
  leadTimeDays: number;
  safetyStockDays: number;
  targetCoverageDays: number;
  minimumStock: number;
  moq: number;
  packSize: number;
  reorderPoint: number;
  targetStock: number;
  reorderDate: string | null;
  expectedDeliveryDate: string | null;
  recommendedQuantity: number;
  needsReorder: boolean;
  unitCost: number;
  estimatedTotal: number;
  priority: ReorderPriority;
  confidence: ReorderConfidence;
  lowConfidenceReason: string | null;
  reasons: string[];
}

const MIN_DEMAND_UNITS = 5;
const DEFAULT_LEAD_TIME_DAYS = 7;
const DEFAULT_SAFETY_STOCK_DAYS = 7;
const DEFAULT_TARGET_COVERAGE_DAYS = 30;

function roundUpPack(quantity: number, packSize: number) {
  if (packSize <= 1) return quantity;
  return Math.ceil(quantity / packSize) * packSize;
}

function money(value: number) {
  return Number(value.toFixed(2));
}

/** Date-only ISO string (UTC), e.g. 2026-12-24. */
function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date: Date, days: number) {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export async function calculateReorderPlan(options: ReorderFilters = {}): Promise<{
  periodDays: number;
  generatedAt: Date;
  items: ReorderRecommendation[];
}> {
  const periodDays = options.periodDays ?? 30;
  const now = options.now ?? new Date();
  const periodStart = new Date(now.getTime() - periodDays * 24 * 60 * 60 * 1000);

  const soldGroups = await prisma.orderItem.groupBy({
    by: ['variantId'],
    _sum: { quantity: true },
    where: {
      order: {
        status: { not: 'CANCELLED' },
        orderDate: { gte: periodStart },
      },
    },
  });
  const soldByVariant = new Map<string, number>();
  for (const group of soldGroups) {
    soldByVariant.set(group.variantId, group._sum.quantity ?? 0);
  }

  const returnGroups = await prisma.returnItem.groupBy({
    by: ['variantId'],
    _sum: { restockedQty: true },
    where: {
      orderItem: {
        order: {
          status: { not: 'CANCELLED' },
          orderDate: { gte: periodStart },
        },
      },
      return: {
        status: { in: ['RECEIVED', 'INSPECTED', 'RESTOCKED'] },
        OR: [
          { restockedAt: { gte: periodStart } },
          { restockedAt: null, createdAt: { gte: periodStart } },
        ],
      },
    },
  });
  const returnedByVariant = new Map<string, number>();
  for (const group of returnGroups) {
    returnedByVariant.set(group.variantId, group._sum.restockedQty ?? 0);
  }

  const purchaseItems = await prisma.purchaseItem.findMany({
    select: { variantId: true, quantity: true, receivedQty: true },
  });
  const incomingByVariant = new Map<string, number>();
  for (const item of purchaseItems) {
    const openQuantity = item.quantity - item.receivedQty;
    if (openQuantity > 0) {
      incomingByVariant.set(item.variantId, (incomingByVariant.get(item.variantId) ?? 0) + openQuantity);
    }
  }

  const openPurchaseOrderItems = await prisma.purchaseOrderItem.findMany({
    where: { purchaseOrder: { status: { in: ['DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED'] } } },
    select: { variantId: true, quantity: true, receivedQty: true },
  });
  const onOrderByVariant = new Map<string, number>();
  for (const item of openPurchaseOrderItems) {
    const openQuantity = item.quantity - item.receivedQty;
    if (openQuantity > 0) {
      onOrderByVariant.set(item.variantId, (onOrderByVariant.get(item.variantId) ?? 0) + openQuantity);
    }
  }

  const variants = await prisma.productVariant.findMany({
    where: {
      deletedAt: null,
      ...(options.includeDisabled ? {} : { isActive: true }),
      product: {
        deletedAt: null,
        ...(options.includeDisabled ? {} : { isActive: true }),
        ...(options.categoryId ? { categoryId: options.categoryId } : {}),
        ...(options.manufacturerId ? { manufacturerId: options.manufacturerId } : {}),
      },
      ...(options.colourId ? { colourId: options.colourId } : {}),
      ...(options.sizeId ? { sizeId: options.sizeId } : {}),
      ...(options.supplierId ? { preferredSupplierId: options.supplierId } : {}),
      ...(options.search
        ? {
            OR: [
              { sku: { contains: options.search, mode: 'insensitive' } },
              { barcodeValue: { contains: options.search, mode: 'insensitive' } },
              { product: { name: { contains: options.search, mode: 'insensitive' } } },
              { product: { designCode: { contains: options.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    },
    include: {
      product: { include: { category: true, manufacturer: true } },
      colour: true,
      size: true,
      balance: true,
      preferredSupplier: true,
    },
    orderBy: [{ product: { name: 'asc' } }, { sku: 'asc' }],
  });

  const items: ReorderRecommendation[] = variants.map((variant) => {
    const supplier = variant.preferredSupplier;
    const supplierActive = Boolean(supplier?.isActive) && !supplier?.deletedAt;
    const grossUnitsSold = soldByVariant.get(variant.id) ?? 0;
    const returnedUnits = Math.min(returnedByVariant.get(variant.id) ?? 0, grossUnitsSold);
    const netUnitsSold = Math.max(0, grossUnitsSold - returnedUnits);
    const physicalStock = variant.balance?.onHand ?? 0;
    const reservedStock = variant.balance?.reserved ?? 0;
    const availableStock = physicalStock - reservedStock;
    const incomingStock = incomingByVariant.get(variant.id) ?? 0;
    const onOrderStock = onOrderByVariant.get(variant.id) ?? 0;
    const inventoryPosition = availableStock + incomingStock + onOrderStock;

    const leadTimeDays = supplier?.leadTimeDays ?? DEFAULT_LEAD_TIME_DAYS;
    const safetyStockDays = supplier?.safetyStockDays ?? DEFAULT_SAFETY_STOCK_DAYS;
    const targetCoverageDays = variant.targetCoverageDays ?? DEFAULT_TARGET_COVERAGE_DAYS;
    const minimumStock = variant.minStock ?? 0;
    const moq = Math.max(1, variant.moq ?? 1);
    const packSize = Math.max(1, variant.packSize ?? 1);
    const averageDailyDemand = netUnitsSold / periodDays;

    const reorderPoint = averageDailyDemand * (leadTimeDays + safetyStockDays);
    const targetStock = averageDailyDemand * (leadTimeDays + targetCoverageDays);

    const reasons: string[] = [];
    let lowConfidence = false;
    let lowConfidenceReason: string | null = null;

    let recommendedQuantity = Math.max(0, targetStock - inventoryPosition);

    const disabled = variant.discontinued || !variant.reorderEnabled;
    if (disabled) {
      recommendedQuantity = 0;
      reasons.push('Replenishment is disabled or the variant is discontinued.');
    } else if (!supplierActive && variant.preferredSupplierId) {
      recommendedQuantity = 0;
      reasons.push('The preferred supplier is inactive, so no purchase is recommended.');
    } else if (grossUnitsSold < MIN_DEMAND_UNITS) {
      lowConfidence = true;
      lowConfidenceReason = `Demand history is below ${MIN_DEMAND_UNITS} units in the selected ${periodDays}-day period.`;
      if (averageDailyDemand === 0) {
        if (minimumStock > 0 && inventoryPosition < minimumStock) {
          recommendedQuantity = minimumStock - inventoryPosition;
          reasons.push(`No reliable sales history; falling back to the configured minimum stock of ${minimumStock} units.`);
        } else {
          recommendedQuantity = 0;
          reasons.push('No reliable sales history and no minimum stock fallback is configured.');
        }
      } else {
        reasons.push(`Low confidence because demand history is below ${MIN_DEMAND_UNITS} units.`);
      }
    }

    if (recommendedQuantity > 0) {
      if (moq > 1 && recommendedQuantity < moq) {
        recommendedQuantity = moq;
        reasons.push(`Raised to the supplier minimum order quantity of ${moq} units.`);
      }
      const rounded = roundUpPack(recommendedQuantity, packSize);
      if (rounded !== recommendedQuantity) {
        recommendedQuantity = rounded;
        reasons.push(`Rounded up to the pack size of ${packSize} units.`);
      }
    }

    recommendedQuantity = Math.max(0, Math.trunc(recommendedQuantity));

    // Order-by date: stock cover minus the supplier lead time. The order must be
    // placed on this date so the delivery arrives before stock runs out.
    let reorderDate: string | null = null;
    let expectedDeliveryDate: string | null = null;
    const blockedBySupplier = disabled || Boolean(variant.preferredSupplierId && !supplierActive);
    if (!blockedBySupplier) {
      if (averageDailyDemand > 0) {
        const daysOfCover = Math.max(0, availableStock) / averageDailyDemand;
        const daysUntilOrder = Math.max(0, Math.floor(daysOfCover - leadTimeDays));
        const orderDay = addDays(now, daysUntilOrder);
        reorderDate = isoDate(orderDay);
        expectedDeliveryDate = isoDate(addDays(orderDay, leadTimeDays));
      } else if (recommendedQuantity > 0) {
        reorderDate = isoDate(now);
        expectedDeliveryDate = isoDate(addDays(now, leadTimeDays));
      }
    }

    if (!blockedBySupplier) {
      reasons.unshift(
        `Average daily demand is ${averageDailyDemand.toFixed(2)} units over ${periodDays} days; reorder point is ${reorderPoint.toFixed(2)} units; target stock is ${targetStock.toFixed(2)} units.`,
      );
      reasons.push(
        `Physical stock is ${physicalStock}, reserved is ${reservedStock}, available is ${availableStock}, incoming is ${incomingStock}, on open purchase orders is ${onOrderStock}; inventory position is ${inventoryPosition}.`,
      );
      if (reorderDate && expectedDeliveryDate) {
        reasons.push(
          `Supplier lead time is ${leadTimeDays} days; place the order by ${reorderDate} so it is expected by ${expectedDeliveryDate}.`,
        );
      }
      if (recommendedQuantity > 0) {
        reasons.push(`Recommended purchase quantity is ${recommendedQuantity} units.`);
      } else {
        reasons.push('Stock is sufficient; no purchase is recommended.');
      }
    }

    const unitCostNumber = variant.unitCost
      ? Number(variant.unitCost)
      : Number(variant.costPrice) > 0
        ? Number(variant.costPrice)
        : Number(variant.product.costPrice);

    let priority: ReorderPriority = 'none';
    if (recommendedQuantity > 0) {
      if (availableStock <= 0) priority = 'critical';
      else if (availableStock <= reorderPoint) priority = 'high';
      else priority = 'medium';
    } else if (availableStock <= 0 && (grossUnitsSold > 0 || minimumStock > 0)) {
      priority = 'critical';
    }

    const estimatedTotal = money(recommendedQuantity * unitCostNumber);

    return {
      variantId: variant.id,
      productId: variant.product.id,
      sku: variant.sku,
      barcode: variant.barcodeValue,
      productName: variant.product.name,
      designCode: variant.product.designCode,
      categoryId: variant.product.categoryId,
      categoryName: variant.product.category.name,
      colour: variant.colour.name,
      size: variant.size.label,
      supplierId: supplier?.id ?? null,
      supplierName: supplier?.name ?? null,
      supplierActive,
      physicalStock,
      reservedStock,
      availableStock,
      incomingStock,
      onOrderStock,
      inventoryPosition,
      periodDays,
      grossUnitsSold,
      returnedUnits,
      netUnitsSold,
      averageDailyDemand: money(averageDailyDemand),
      leadTimeDays,
      safetyStockDays,
      targetCoverageDays,
      minimumStock,
      moq,
      packSize,
      reorderPoint: money(reorderPoint),
      targetStock: money(targetStock),
      reorderDate,
      expectedDeliveryDate,
      recommendedQuantity,
      needsReorder: recommendedQuantity > 0,
      unitCost: money(unitCostNumber),
      estimatedTotal,
      priority,
      confidence: lowConfidence ? 'low' : 'high',
      lowConfidenceReason,
      reasons,
    };
  });

  return {
    periodDays,
    generatedAt: now,
    items,
  };
}
