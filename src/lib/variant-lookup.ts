import type { Prisma } from '@prisma/client';
import { prisma } from './db';
import { variantInclude } from './products';
import { formatLocation } from './location';

type Db = Prisma.TransactionClient | typeof prisma;

export async function findVariantByCode(codeRaw: string, db: Db = prisma, opts: { includeDeleted?: boolean } = {}) {
  const code = codeRaw.trim();
  if (!code) return null;
  const where: Prisma.ProductVariantWhereInput = {
    OR: [
      { sku: code.toUpperCase() },
      { barcodeValue: code },
      { gtin: code },
      { barcodes: { some: { value: code } } },
    ],
    ...(opts.includeDeleted ? {} : { deletedAt: null }),
  };
  return db.productVariant.findFirst({ where, include: variantInclude });
}

export function variantPublic(v: Awaited<ReturnType<typeof findVariantByCode>>) {
  if (!v) return null;
  const balance = v.balance;
  const onHand = balance?.onHand ?? 0;
  const reserved = balance?.reserved ?? 0;
  return {
    id: v.id,
    sku: v.sku,
    barcodeValue: v.barcodeValue,
    gtin: v.gtin,
    productId: v.productId,
    productName: v.product.name,
    designCode: v.product.designCode,
    category: v.product.category.name,
    imageUrl: v.imageUrl ?? v.product.imageUrl,
    colour: v.colour.name,
    colourId: v.colourId,
    size: v.size.label,
    sizeId: v.sizeId,
    costPrice: Number(v.costPrice),
    sellingPrice: Number(v.sellingPrice),
    mrp: v.mrp === null ? null : Number(v.mrp),
    weightGrams: v.weightGrams,
    reorderLevel: v.reorderLevel,
    isActive: v.isActive && v.product.isActive,
    location: formatLocation(v.location),
    locationId: v.locationId,
    openingStock: balance?.openingStock ?? 0,
    onHand,
    reserved,
    available: onHand - reserved,
    damaged: balance?.damaged ?? 0,
    qualityHold: balance?.qualityHold ?? 0,
    totalReceived: balance?.totalReceived ?? 0,
    totalSold: balance?.totalSold ?? 0,
    totalReturned: balance?.totalReturned ?? 0,
    barcodes: v.barcodes.map((b) => ({ id: b.id, format: b.format, value: b.value, printCount: b.printCount, lastPrintedAt: b.lastPrintedAt, generatedAt: b.generatedAt })),
  };
}
