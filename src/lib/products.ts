import { Prisma } from '@prisma/client';
import { prisma } from './db';
import { ApiError } from './http';
import { buildSku, mergeSkuSettings, normaliseColourName, validateBarcodeValue, validateSkuFormat, type SkuSettings } from './sku';
import { applyMovement, getDefaultWarehouse, TX_OPTIONS } from './inventory';
import { nextDocumentNumber } from './numbering';
import type { SessionUser } from './auth';
import { CACHE_TAGS, cachedRead } from './server-cache';
import { landedCost, readCostBreakdown, type CostBreakdown } from './cost-breakdown';
import { assertProductCompliance } from './product-compliance';

const loadSkuSettings = cachedRead('sku-rules', [CACHE_TAGS.skuRules], async (): Promise<SkuSettings> => {
  const row = await prisma.setting.findUnique({ where: { key: 'sku_rules' } });
  return mergeSkuSettings(row?.value);
}, 300);

export function getSkuSettings(): Promise<SkuSettings> {
  return loadSkuSettings();
}

export const variantInclude = {
  product: { include: { category: true } },
  colour: true,
  size: true,
  location: { include: { warehouse: true } },
  balance: true,
  barcodes: true,
  preferredSupplier: true,
} satisfies Prisma.ProductVariantInclude;

export type VariantWithRelations = Prisma.ProductVariantGetPayload<{ include: typeof variantInclude }>;

export function variantLabel(v: { colour: { name: string }; size: { label: string } }) {
  return `${v.colour.name} / ${v.size.label}`;
}

export interface VariantCreateInput {
  colourId: string;
  sizeId: string;
  sku?: string;
  costPrice?: number;
  sellingPrice?: number;
  mrp?: number;
  weightGrams?: number | null;
  imageUrl?: string | null;
  reorderLevel?: number;
  locationId?: string | null;
  openingStock?: number;
  gtin?: string | null;
}

function asMoney(value: Prisma.Decimal | number | string | undefined) {
  const n = Number(value ?? 0);
  return new Prisma.Decimal(Number.isFinite(n) ? n : 0);
}

/**
 * Create product with optional cartesian variants. All variants get a unique SKU,
 * an internal Code 128 barcode value, an inventory balance and an OPENING movement.
 */
export async function createProduct(
  input: {
    name: string;
    designCode: string;
    categoryId: string;
    manufacturerId?: string | null;
    brand?: string;
    description?: string | null;
    imageUrl?: string | null;
    costPrice: number;
    sellingPrice: number;
    mrp: number;
    hsnCode: string;
    gstRate: number;
    isActive?: boolean;
    variants?: VariantCreateInput[];
  } & Partial<CostBreakdown>,
  user: SessionUser,
) {
  const settings = await getSkuSettings();
  assertProductCompliance({
    hsnCode: input.hsnCode,
    gstRate: Number(input.gstRate),
    mrp: Number(input.mrp),
    sellingPrice: Number(input.sellingPrice),
  });
  const category = await prisma.category.findUnique({ where: { id: input.categoryId } });
  if (!category) throw new ApiError(422, 'Select a valid product category.', 'INVALID_CATEGORY');
  if (input.manufacturerId) {
    const manufacturer = await prisma.manufacturer.findFirst({ where: { id: input.manufacturerId, deletedAt: null } });
    if (!manufacturer) throw new ApiError(422, 'Select a valid manufacturer.', 'INVALID_MANUFACTURER');
  }
  const designCode = input.designCode.trim().toUpperCase();
  const dup = await prisma.product.findFirst({ where: { designCode, categoryId: input.categoryId } });
  if (dup) throw new ApiError(409, `Design code ${designCode} already exists in ${category.name}.`, 'DUPLICATE_DESIGN');

  const variants = input.variants ?? [];
  const seen = new Set<string>();
  for (const v of variants) {
    const key = `${v.colourId}:${v.sizeId}`;
    if (seen.has(key)) throw new ApiError(422, 'Duplicate colour and size combination in variants.', 'DUPLICATE_VARIANT');
    seen.add(key);
  }
  let resolvedVariants: (VariantCreateInput & { sku: string })[] = [];
  if (variants.length) {
    const [colours, sizes, locations] = await Promise.all([
      prisma.colour.findMany({ where: { id: { in: [...new Set(variants.map((v) => v.colourId))] } } }),
      prisma.size.findMany({ where: { id: { in: [...new Set(variants.map((v) => v.sizeId))] } } }),
      prisma.warehouseLocation.findMany({
        where: { id: { in: variants.map((v) => v.locationId).filter((x): x is string => Boolean(x)) } },
      }),
    ]);
    const colourMap = new Map(colours.map((c) => [c.id, c]));
    const sizeMap = new Map(sizes.map((s) => [s.id, s]));
    if (colourMap.size !== new Set(variants.map((v) => v.colourId)).size) throw new ApiError(422, 'One or more colours are invalid.', 'INVALID_COLOUR');
    if (sizeMap.size !== new Set(variants.map((v) => v.sizeId)).size) throw new ApiError(422, 'One or more sizes are invalid.', 'INVALID_SIZE');
    if (locations.length !== new Set(variants.map((v) => v.locationId).filter(Boolean)).size) {
      throw new ApiError(422, 'One or more warehouse locations are invalid.', 'INVALID_LOCATION');
    }
    resolvedVariants = variants.map((v) => {
      assertProductCompliance({
        gtin: v.gtin ?? null,
        mrp: Number(v.mrp ?? input.mrp),
        sellingPrice: Number(v.sellingPrice ?? input.sellingPrice),
      });
      const colour = colourMap.get(v.colourId)!;
      const size = sizeMap.get(v.sizeId)!;
      const sku = v.sku?.trim()
        ? validateSkuFormat(v.sku)
        : buildSku({
            categoryName: category.name,
            categoryCode: category.code,
            designCode,
            colourName: colour.name,
            colourCode: colour.code,
            sizeLabel: size.label,
            sizeSortOrder: size.sortOrder,
          }, settings);
      return { ...v, sku };
    });
    const skus = resolvedVariants.map((p) => p.sku);
    if (new Set(skus).size !== skus.length) throw new ApiError(409, 'SKU generation produced duplicates. Check colour and size codes.', 'DUPLICATE_SKU');
    const existing = await prisma.productVariant.findMany({ where: { OR: [{ sku: { in: skus } }, { barcodeValue: { in: skus } }] }, select: { sku: true } });
    if (existing.length) {
      throw new ApiError(409, `SKU already exists: ${existing.map((e) => e.sku).join(', ')}`, 'DUPLICATE_SKU', { skus: existing.map((e) => e.sku) });
    }
    const gtins = resolvedVariants.map((v) => v.gtin?.trim()).filter((g): g is string => Boolean(g));
    if (gtins.length) {
      const gtinClash = await prisma.productVariant.findFirst({ where: { gtin: { in: gtins } }, select: { gtin: true } });
      if (gtinClash) throw new ApiError(409, `GTIN ${gtinClash.gtin} is already in use.`, 'DUPLICATE_GTIN');
    }
  }

  const breakdown = readCostBreakdown(input);
  const variantActualCost = landedCost(Number(input.costPrice) || 0, breakdown);

  return prisma.$transaction(async (tx) => {
    const productCode = await nextDocumentNumber(tx, 'PRD');
    const warehouse = await getDefaultWarehouse(tx);
    const product = await tx.product.create({
      data: {
        productCode,
        name: input.name.trim(),
        designCode,
        categoryId: input.categoryId,
        manufacturerId: input.manufacturerId || null,
        brand: input.brand?.trim() || 'ZIVBELLE',
        description: input.description?.trim() || null,
        imageUrl: input.imageUrl?.trim() || null,
        costPrice: asMoney(input.costPrice),
        ...breakdown,
        sellingPrice: asMoney(input.sellingPrice),
        mrp: asMoney(input.mrp),
        hsnCode: input.hsnCode.trim(),
        gstRate: asMoney(input.gstRate),
        isActive: input.isActive ?? true,
        createdById: user.id,
      },
    });
    for (const v of resolvedVariants) {
      const variant = await tx.productVariant.create({
        data: {
          productId: product.id,
          colourId: v.colourId,
          sizeId: v.sizeId,
          sku: v.sku.toUpperCase(),
          barcodeValue: validateBarcodeValue(v.sku.toUpperCase()),
          gtin: v.gtin?.trim() || null,
          costPrice: asMoney(v.costPrice ?? variantActualCost),
          sellingPrice: asMoney(v.sellingPrice ?? input.sellingPrice),
          mrp: asMoney(v.mrp ?? input.mrp),
          weightGrams: v.weightGrams ?? null,
          imageUrl: v.imageUrl?.trim() || null,
          reorderLevel: v.reorderLevel ?? 5,
          locationId: v.locationId ?? null,
        },
      });
      await tx.inventoryBalance.create({
        data: { variantId: variant.id, warehouseId: warehouse.id, locationId: v.locationId ?? null },
      });
      await tx.barcode.create({
        data: { variantId: variant.id, format: 'CODE128', value: variant.barcodeValue, generatedById: user.id, printCount: 0 },
      });
      if ((v.openingStock ?? 0) > 0) {
        await applyMovement(tx, {
          variantId: variant.id,
          warehouseId: warehouse.id,
          type: 'OPENING',
          onHandDelta: v.openingStock,
          reason: 'Opening stock entered with product creation',
          referenceType: 'VARIANT',
          referenceId: variant.id,
          createdById: user.id,
        });
      }
    }
    return product;
  }, TX_OPTIONS);
}

/** Create one variant for an existing product. SKU is generated or supplied and checked for uniqueness. */
export async function createVariant(
  input: {
    productId: string;
    colourId: string;
    sizeId: string;
    sku?: string;
    costPrice?: number;
    sellingPrice?: number;
    mrp?: number;
    weightGrams?: number | null;
    imageUrl?: string | null;
    reorderLevel?: number;
    locationId?: string | null;
    openingStock?: number;
    gtin?: string | null;
  },
  user: SessionUser,
) {
  const settings = await getSkuSettings();
  const product = await prisma.product.findFirst({ where: { id: input.productId, deletedAt: null }, include: { category: true } });
  if (!product) throw new ApiError(404, 'Product not found.', 'PRODUCT_NOT_FOUND');
  if (!product.isActive) throw new ApiError(422, 'Select an active product for the new variant.', 'PRODUCT_INACTIVE');
  assertProductCompliance({
    gtin: input.gtin ?? null,
    mrp: Number(input.mrp ?? product.mrp),
    sellingPrice: Number(input.sellingPrice ?? product.sellingPrice),
  });
  const [colour, size, location] = await Promise.all([
    prisma.colour.findUnique({ where: { id: input.colourId } }),
    prisma.size.findUnique({ where: { id: input.sizeId } }),
    input.locationId ? prisma.warehouseLocation.findUnique({ where: { id: input.locationId } }) : Promise.resolve(null),
  ]);
  if (!colour) throw new ApiError(422, 'Select a valid colour.', 'INVALID_COLOUR');
  if (!size) throw new ApiError(422, 'Select a valid size.', 'INVALID_SIZE');
  if (input.locationId && !location) throw new ApiError(422, 'Select a valid warehouse location.', 'INVALID_LOCATION');
  const dupCombo = await prisma.productVariant.findUnique({
    where: { productId_colourId_sizeId: { productId: product.id, colourId: colour.id, sizeId: size.id } },
  });
  if (dupCombo) throw new ApiError(409, 'This colour and size combination already exists for the product.', 'DUPLICATE_VARIANT');

  const sku = input.sku?.trim()
    ? validateSkuFormat(input.sku)
    : buildSku({
        categoryName: product.category.name,
        categoryCode: product.category.code,
        designCode: product.designCode,
        colourName: colour.name,
        colourCode: colour.code,
        sizeLabel: size.label,
        sizeSortOrder: size.sortOrder,
      }, settings);
  const existingSku = await prisma.productVariant.findFirst({ where: { OR: [{ sku }, { barcodeValue: sku }] } });
  if (existingSku) throw new ApiError(409, `SKU ${sku} is already in use.`, 'DUPLICATE_SKU');
  const gtinValue = input.gtin?.trim() || null;
  if (gtinValue) {
    const gtinClash = await prisma.productVariant.findFirst({ where: { gtin: gtinValue }, select: { sku: true } });
    if (gtinClash) throw new ApiError(409, `GTIN ${gtinValue} is already used by ${gtinClash.sku}.`, 'DUPLICATE_GTIN');
  }

  return prisma.$transaction(async (tx) => {
    const warehouse = await getDefaultWarehouse(tx);
    const variant = await tx.productVariant.create({
      data: {
        productId: product.id,
        colourId: colour.id,
        sizeId: size.id,
        sku,
        barcodeValue: validateBarcodeValue(sku),
        gtin: input.gtin?.trim() || null,
        costPrice: asMoney(input.costPrice ?? landedCost(Number(product.costPrice), product)),
        sellingPrice: asMoney(input.sellingPrice ?? Number(product.sellingPrice)),
        mrp: asMoney(input.mrp ?? Number(product.mrp)),
        weightGrams: input.weightGrams ?? null,
        imageUrl: input.imageUrl?.trim() || null,
        reorderLevel: input.reorderLevel ?? 5,
        locationId: location?.id ?? null,
      },
    });
    await tx.inventoryBalance.create({
      data: { variantId: variant.id, warehouseId: warehouse.id, locationId: location?.id ?? null },
    });
    await tx.barcode.create({
      data: { variantId: variant.id, format: 'CODE128', value: variant.barcodeValue, generatedById: user.id },
    });
    if ((input.openingStock ?? 0) > 0) {
      await applyMovement(tx, {
        variantId: variant.id,
        warehouseId: warehouse.id,
        type: 'OPENING',
        onHandDelta: input.openingStock,
        reason: 'Opening stock entered with variant creation',
        referenceType: 'VARIANT',
        referenceId: variant.id,
        createdById: user.id,
      });
    }
    return variant;
  }, TX_OPTIONS);
}

/** Update variant. An existing SKU/barcode value is never regenerated automatically. */
export async function updateVariant(
  id: string,
  input: {
    sku?: string;
    colourId?: string;
    sizeId?: string;
    costPrice?: number;
    sellingPrice?: number;
    mrp?: number;
    weightGrams?: number | null;
    imageUrl?: string | null;
    reorderLevel?: number;
    locationId?: string | null;
    gtin?: string | null;
    isActive?: boolean;
    newBarcode?: boolean;
  },
  user: SessionUser,
) {
  const variant = await prisma.productVariant.findUnique({ where: { id }, include: { balance: true, barcodes: true } });
  if (!variant) throw new ApiError(404, 'Variant not found.', 'VARIANT_NOT_FOUND');
  if (input.gtin !== undefined || input.mrp !== undefined || input.sellingPrice !== undefined) {
    assertProductCompliance({
      ...(input.gtin !== undefined ? { gtin: input.gtin } : {}),
      ...(input.mrp !== undefined || input.sellingPrice !== undefined
        ? { mrp: Number(input.mrp ?? variant.mrp ?? 0), sellingPrice: Number(input.sellingPrice ?? variant.sellingPrice) }
        : {}),
    });
  }
  if (input.gtin?.trim()) {
    const gtinClash = await prisma.productVariant.findFirst({ where: { gtin: input.gtin.trim(), NOT: { id } }, select: { sku: true } });
    if (gtinClash) throw new ApiError(409, `GTIN ${input.gtin.trim()} is already used by ${gtinClash.sku}.`, 'DUPLICATE_GTIN');
  }

  const data: Prisma.ProductVariantUpdateInput = {};
  if (input.colourId || input.sizeId) {
    const colourId = input.colourId ?? variant.colourId;
    const sizeId = input.sizeId ?? variant.sizeId;
    const combo = await prisma.productVariant.findUnique({
      where: { productId_colourId_sizeId: { productId: variant.productId, colourId, sizeId } },
    });
    if (combo && combo.id !== variant.id) throw new ApiError(409, 'This colour and size combination already exists for the product.', 'DUPLICATE_VARIANT');
    data.colour = { connect: { id: colourId } };
    data.size = { connect: { id: sizeId } };
  }
  let skuChangedTo: string | null = null;
  if (input.sku !== undefined) {
    if (user.role !== 'ADMIN') throw new ApiError(403, 'Only an administrator can edit a SKU.', 'SKU_EDIT_FORBIDDEN');
    const newSku = validateSkuFormat(input.sku);
    if (newSku !== variant.sku) {
      if (variant.barcodes.some((b) => b.printCount > 0)) {
        throw new ApiError(409, 'This SKU was already printed on labels and cannot be changed.', 'SKU_PRINTED');
      }
      const clash = await prisma.productVariant.findFirst({ where: { OR: [{ sku: newSku }, { barcodeValue: newSku }], NOT: { id } } });
      if (clash) throw new ApiError(409, `SKU ${newSku} is already in use.`, 'DUPLICATE_SKU');
      data.sku = newSku;
      data.barcodeValue = validateBarcodeValue(newSku);
      skuChangedTo = newSku;
    }
  }
  if (input.newBarcode && user.role === 'ADMIN' && input.sku === undefined) {
    const newBarcode = validateBarcodeValue(variant.sku);
    // intentionally keeps SKU; allows re-issuing an internal barcode value equal to the SKU
    data.barcodeValue = newBarcode;
  }
  if (input.costPrice !== undefined) data.costPrice = asMoney(input.costPrice);
  if (input.sellingPrice !== undefined) data.sellingPrice = asMoney(input.sellingPrice);
  if (input.mrp !== undefined) data.mrp = asMoney(input.mrp);
  if (input.weightGrams !== undefined) data.weightGrams = input.weightGrams;
  if (input.imageUrl !== undefined) data.imageUrl = input.imageUrl?.trim() || null;
  if (input.reorderLevel !== undefined) data.reorderLevel = input.reorderLevel;
  if (input.locationId !== undefined) data.location = input.locationId ? { connect: { id: input.locationId } } : { disconnect: true };
  if (input.gtin !== undefined) data.gtin = input.gtin?.trim() || null;
  if (input.isActive !== undefined) data.isActive = input.isActive;

  return prisma.$transaction(async (tx) => {
    const updated = await tx.productVariant.update({ where: { id }, data });
    if (skuChangedTo) {
      // Keep barcode records in the same transaction as the SKU change.
      await tx.barcode.updateMany({ where: { variantId: id, format: 'CODE128' }, data: { value: skuChangedTo } });
      await tx.barcode.updateMany({ where: { variantId: id, format: 'QRCODE' }, data: { value: skuChangedTo } });
    }
    if (input.locationId !== undefined) {
      await tx.inventoryBalance.updateMany({ where: { variantId: id }, data: { locationId: input.locationId } });
    }
    return updated;
  }, TX_OPTIONS);
}

export async function nextVariantSkuPreview(productId: string, colourId: string, sizeId: string) {
  const settings = await getSkuSettings();
  const product = await prisma.product.findUnique({ where: { id: productId }, include: { category: true } });
  if (!product) throw new ApiError(404, 'Product not found.', 'PRODUCT_NOT_FOUND');
  const [colour, size] = await Promise.all([prisma.colour.findUnique({ where: { id: colourId } }), prisma.size.findUnique({ where: { id: sizeId } })]);
  if (!colour || !size) throw new ApiError(422, 'Select a valid colour and size.', 'INVALID_VARIANT');
  return buildSku({
    categoryName: product.category.name,
    categoryCode: product.category.code,
    designCode: product.designCode,
    colourName: colour.name,
    colourCode: colour.code,
    sizeLabel: size.label,
    sizeSortOrder: size.sortOrder,
  }, settings);
}

export function normaliseColour(value: string) {
  return normaliseColourName(value).toUpperCase();
}
