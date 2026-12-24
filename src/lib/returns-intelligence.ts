import type { Prisma } from '@prisma/client';
import { prisma } from './db';
import { returnReasonLabel } from './returns';

/** A return rate is shown only when at least this many units were sold. */
export const MIN_RATE_SAMPLE = 5;

export interface IntelligenceVariant {
  sku: string;
  costPrice: number;
  colour: string;
  size: string;
  productId: string;
  productName: string;
  designCode: string;
  category: string;
  manufacturer: string | null;
}

export interface IntelligenceSale {
  variantId: string;
  quantity: number;
  variant: IntelligenceVariant;
}

export interface IntelligenceReturn {
  variantId: string;
  quantity: number;
  inspectedQty: number;
  condition: string | null;
  reasonCode: string | null;
  variant: IntelligenceVariant;
}

export interface ProductRateRow {
  productId: string;
  productName: string;
  designCode: string;
  category: string;
  manufacturer: string | null;
  soldUnits: number;
  returnedUnits: number;
  returnRate: number | null;
  mainReason: string;
  estimatedCost: number;
}

export interface SizeRateRow {
  productId: string;
  productName: string;
  designCode: string;
  size: string;
  soldUnits: number;
  returnedUnits: number;
  returnRate: number | null;
  mainReason: string;
}

export interface ReasonRow {
  code: string | null;
  label: string;
  units: number;
  share: number | null;
}

export interface QualityRow {
  productId: string;
  productName: string;
  designCode: string;
  manufacturer: string | null;
  returnedUnits: number;
  damagedUnits: number;
  defectUnits: number;
}

export interface ReturnsIntelligence {
  soldUnits: number;
  returnedUnits: number;
  returnRate: number | null;
  damagedUnits: number;
  defectUnits: number;
  estimatedCost: number;
  unclassifiedUnits: number;
  products: ProductRateRow[];
  sizes: SizeRateRow[];
  reasons: ReasonRow[];
  quality: QualityRow[];
}

const UNCLASSIFIED_LABEL = 'Not classified';
const NO_RETURNS_LABEL = '—';

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

/** Percent returned of sold units, or null when sold units are below the minimum sample. */
export function returnRate(returnedUnits: number, soldUnits: number): number | null {
  if (soldUnits < MIN_RATE_SAMPLE) return null;
  return round1((returnedUnits / soldUnits) * 100);
}

function productEntry(products: Map<string, { row: Omit<ProductRateRow, 'returnRate' | 'mainReason'>; reasons: Map<string, number> }>, variant: IntelligenceVariant) {
  const existing = products.get(variant.productId);
  if (existing) return existing;
  const created = {
    row: {
      productId: variant.productId, productName: variant.productName, designCode: variant.designCode,
      category: variant.category, manufacturer: variant.manufacturer, soldUnits: 0, returnedUnits: 0, estimatedCost: 0,
    },
    reasons: new Map<string, number>(),
  };
  products.set(variant.productId, created);
  return created;
}

function sizeEntry(sizes: Map<string, { row: Omit<SizeRateRow, 'returnRate' | 'mainReason'>; reasons: Map<string, number> }>, variant: IntelligenceVariant) {
  const key = `${variant.productId}|${variant.size}`;
  const existing = sizes.get(key);
  if (existing) return existing;
  const created = {
    row: { productId: variant.productId, productName: variant.productName, designCode: variant.designCode, size: variant.size, soldUnits: 0, returnedUnits: 0 },
    reasons: new Map<string, number>(),
  };
  sizes.set(key, created);
  return created;
}

function matchesSearch(variant: IntelligenceVariant, search: string): boolean {
  if (!search) return true;
  const q = search.toLowerCase();
  return [variant.sku, variant.productName, variant.designCode, variant.category, variant.colour, variant.size, variant.manufacturer ?? '']
    .some((value) => value.toLowerCase().includes(q));
}

function mainReason(counts: Map<string, number>): string {
  let topKey: string | null = null;
  let topUnits = 0;
  for (const [key, units] of counts) {
    if (units > topUnits) {
      topKey = key;
      topUnits = units;
    }
  }
  if (topKey === null) return NO_RETURNS_LABEL;
  if (topKey === '') return UNCLASSIFIED_LABEL;
  return returnReasonLabel(topKey) ?? topKey;
}

function byRateThenReturned(a: { returnRate: number | null; returnedUnits: number }, b: { returnRate: number | null; returnedUnits: number }) {
  if (a.returnRate === null && b.returnRate !== null) return 1;
  if (a.returnRate !== null && b.returnRate === null) return -1;
  if (a.returnRate !== null && b.returnRate !== null && a.returnRate !== b.returnRate) return b.returnRate - a.returnRate;
  return b.returnedUnits - a.returnedUnits;
}

export function computeReturnsIntelligence(
  sales: IntelligenceSale[],
  returns: IntelligenceReturn[],
  search = '',
): ReturnsIntelligence {
  const q = search.trim();
  const products = new Map<string, { row: Omit<ProductRateRow, 'returnRate' | 'mainReason'>; reasons: Map<string, number> }>();
  const sizes = new Map<string, { row: Omit<SizeRateRow, 'returnRate' | 'mainReason'>; reasons: Map<string, number> }>();
  const qualities = new Map<string, QualityRow>();
  const reasons = new Map<string, number>();
  let soldUnits = 0;
  let returnedUnits = 0;
  let damagedUnits = 0;
  let defectUnits = 0;
  let estimatedCost = 0;
  let unclassifiedUnits = 0;

  for (const sale of sales) {
    if (!matchesSearch(sale.variant, q)) continue;
    const v = sale.variant;
    soldUnits += sale.quantity;
    const p = productEntry(products, v);
    p.row.soldUnits += sale.quantity;
    const s = sizeEntry(sizes, v);
    s.row.soldUnits += sale.quantity;
  }

  for (const ret of returns) {
    if (!matchesSearch(ret.variant, q)) continue;
    const v = ret.variant;
    const reasonKey = ret.reasonCode ?? '';
    const cost = ret.quantity * v.costPrice;
    returnedUnits += ret.quantity;
    estimatedCost += cost;
    if (!ret.reasonCode) unclassifiedUnits += ret.quantity;
    reasons.set(reasonKey, (reasons.get(reasonKey) ?? 0) + ret.quantity);
    const damaged = ret.condition === 'DAMAGED' ? ret.inspectedQty : 0;
    const defect = ret.reasonCode === 'QUALITY_DEFECT' ? ret.quantity : 0;
    damagedUnits += damaged;
    defectUnits += defect;

    const p = productEntry(products, v);
    p.row.returnedUnits += ret.quantity;
    p.row.estimatedCost += cost;
    p.reasons.set(reasonKey, (p.reasons.get(reasonKey) ?? 0) + ret.quantity);

    const s = sizeEntry(sizes, v);
    s.row.returnedUnits += ret.quantity;
    s.reasons.set(reasonKey, (s.reasons.get(reasonKey) ?? 0) + ret.quantity);

    const qual = qualities.get(v.productId) ?? {
      productId: v.productId, productName: v.productName, designCode: v.designCode,
      manufacturer: v.manufacturer, returnedUnits: 0, damagedUnits: 0, defectUnits: 0,
    };
    qual.returnedUnits += ret.quantity;
    qual.damagedUnits += damaged;
    qual.defectUnits += defect;
    qualities.set(v.productId, qual);
  }

  const productRows: ProductRateRow[] = [...products.values()]
    .map(({ row, reasons: reasonCounts }) => ({
      ...row,
      estimatedCost: round1(row.estimatedCost),
      returnRate: returnRate(row.returnedUnits, row.soldUnits),
      mainReason: mainReason(reasonCounts),
    }))
    .sort((a, b) => byRateThenReturned(a, b) || a.productName.localeCompare(b.productName));

  const sizeRows: SizeRateRow[] = [...sizes.values()]
    .map(({ row, reasons: reasonCounts }) => ({
      ...row,
      returnRate: returnRate(row.returnedUnits, row.soldUnits),
      mainReason: mainReason(reasonCounts),
    }))
    .sort((a, b) => byRateThenReturned(a, b) || a.productName.localeCompare(b.productName) || a.size.localeCompare(b.size));

  const reasonRows: ReasonRow[] = [...reasons.entries()]
    .map(([key, units]) => ({
      code: key || null,
      label: key ? (returnReasonLabel(key) ?? key) : UNCLASSIFIED_LABEL,
      units,
      share: returnedUnits > 0 ? round1((units / returnedUnits) * 100) : null,
    }))
    .sort((a, b) => b.units - a.units || a.label.localeCompare(b.label));

  const qualityRows: QualityRow[] = [...qualities.values()]
    .filter((row) => row.damagedUnits > 0 || row.defectUnits > 0)
    .sort((a, b) => b.damagedUnits - a.damagedUnits || b.defectUnits - a.defectUnits
      || b.returnedUnits - a.returnedUnits || a.productName.localeCompare(b.productName));

  return {
    soldUnits,
    returnedUnits,
    returnRate: returnRate(returnedUnits, soldUnits),
    damagedUnits,
    defectUnits,
    estimatedCost: round1(estimatedCost),
    unclassifiedUnits,
    products: productRows,
    sizes: sizeRows,
    reasons: reasonRows,
    quality: qualityRows,
  };
}

const VARIANT_SELECT = {
  sku: true,
  costPrice: true,
  colour: { select: { name: true } },
  size: { select: { label: true } },
  product: {
    select: {
      id: true,
      name: true,
      designCode: true,
      category: { select: { name: true } },
      manufacturer: { select: { name: true } },
    },
  },
} satisfies Prisma.ProductVariantSelect;

type SelectedVariant = Prisma.ProductVariantGetPayload<{ select: typeof VARIANT_SELECT }>;

function toVariant(v: SelectedVariant): IntelligenceVariant {
  return {
    sku: v.sku,
    costPrice: Number(v.costPrice),
    colour: v.colour.name,
    size: v.size.label,
    productId: v.product.id,
    productName: v.product.name,
    designCode: v.product.designCode,
    category: v.product.category.name,
    manufacturer: v.product.manufacturer?.name ?? null,
  };
}

/**
 * Returns intelligence for delivered orders only.
 * Sold units come from DELIVERED orders with orderDate in the range.
 * Returned units come from non-rejected returns on DELIVERED orders with createdAt in the range.
 */
export async function getReturnsIntelligence(from: Date, to: Date, search = ''): Promise<ReturnsIntelligence> {
  const [orderItems, returnItems] = await Promise.all([
    prisma.orderItem.findMany({
      where: { order: { status: 'DELIVERED', orderDate: { gte: from, lte: to } } },
      select: { variantId: true, quantity: true, variant: { select: VARIANT_SELECT } },
    }),
    prisma.returnItem.findMany({
      where: {
        return: {
          status: { not: 'REJECTED' },
          createdAt: { gte: from, lte: to },
          order: { status: 'DELIVERED' },
        },
      },
      select: {
        variantId: true, quantity: true, inspectedQty: true, condition: true,
        variant: { select: VARIANT_SELECT },
        return: { select: { reasonCode: true } },
      },
    }),
  ]);

  return computeReturnsIntelligence(
    orderItems.map((i) => ({ variantId: i.variantId, quantity: i.quantity, variant: toVariant(i.variant) })),
    returnItems.map((i) => ({
      variantId: i.variantId, quantity: i.quantity, inspectedQty: i.inspectedQty, condition: i.condition,
      reasonCode: i.return.reasonCode, variant: toVariant(i.variant),
    })),
    search,
  );
}
