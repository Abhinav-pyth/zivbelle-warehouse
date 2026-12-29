import { NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';
import { variantInclude } from '@/lib/products';
import { COST_COMPONENTS, landedCost, readCostBreakdown } from '@/lib/cost-breakdown';
import { assertProductCompliance } from '@/lib/product-compliance';

const money = z.number().finite().min(0).max(10_000_000);
const updateSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  designCode: z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/).optional(),
  categoryId: z.string().min(1).optional(),
  manufacturerId: z.string().nullable().optional(),
  brand: z.string().trim().max(80).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  imageUrl: z.string().trim().max(1000).nullable().optional(),
  costPrice: money.optional(),
  sellingPrice: money.optional(),
  mrp: money.optional(),
  hsnCode: z.string().trim().min(1, 'HSN code is required.').max(8, 'HSN code is too long.').optional(),
  gstRate: z.number().finite().min(0, 'GST rate cannot be negative.').max(28, 'GST rate cannot be more than 28 percent.').optional(),
  isActive: z.boolean().optional(),
  transportCost: money.optional(),
  transferCost: money.optional(),
  boxCost: money.optional(),
  polytheneCost: money.optional(),
  paperCost: money.optional(),
  barcodePrinterCost: money.optional(),
  barcodeReaderCost: money.optional(),
  barcodePaperCost: money.optional(),
  otherCost: money.optional(),
});

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiUser(request, { permission: 'products.read' });
    const { id } = await params;
    const product = await prisma.product.findUnique({
      where: { id },
      include: { category: true, variants: { where: { deletedAt: null }, orderBy: { sku: 'asc' }, include: variantInclude } },
    });
    if (!product) throw new ApiError(404, 'Product not found.', 'PRODUCT_NOT_FOUND');
    return NextResponse.json(serialize({ product }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'products.write' });
    const { id } = await params;
    const body = updateSchema.parse(await readJson(request));
    const product = await prisma.product.findUnique({ where: { id } });
    if (!product || product.deletedAt) throw new ApiError(404, 'Product not found.', 'PRODUCT_NOT_FOUND');
    if (body.designCode || body.categoryId) {
      const designCode = (body.designCode ?? product.designCode).toUpperCase();
      const categoryId = body.categoryId ?? product.categoryId;
      const category = await prisma.category.findUnique({ where: { id: categoryId } });
      if (!category) throw new ApiError(422, 'Select a valid category.', 'INVALID_CATEGORY');
      const dup = await prisma.product.findFirst({ where: { designCode, categoryId, NOT: { id } } });
      if (dup) throw new ApiError(409, `Design code ${designCode} already exists in ${category.name}.`, 'DUPLICATE_DESIGN');
    }
    if (body.manufacturerId) {
      const manufacturer = await prisma.manufacturer.findFirst({ where: { id: body.manufacturerId, deletedAt: null } });
      if (!manufacturer) throw new ApiError(422, 'Select a valid manufacturer.', 'INVALID_MANUFACTURER');
    }
    // Check only the fields in this request. Existing values are never changed silently.
    assertProductCompliance({
      ...(body.hsnCode !== undefined ? { hsnCode: body.hsnCode } : {}),
      ...(body.gstRate !== undefined ? { gstRate: body.gstRate } : {}),
      ...(body.mrp !== undefined || body.sellingPrice !== undefined
        ? { mrp: body.mrp ?? Number(product.mrp), sellingPrice: body.sellingPrice ?? Number(product.sellingPrice) }
        : {}),
    });
    const data: Prisma.ProductUncheckedUpdateInput = {};
    if (body.name !== undefined) data.name = body.name;
    if (body.designCode !== undefined) data.designCode = body.designCode.toUpperCase();
    if (body.categoryId !== undefined) data.categoryId = body.categoryId;
    if (body.manufacturerId !== undefined) data.manufacturerId = body.manufacturerId || null;
    if (body.brand !== undefined) data.brand = body.brand || 'ZIVBELLE';
    if (body.description !== undefined) data.description = body.description || null;
    if (body.imageUrl !== undefined) data.imageUrl = body.imageUrl || null;
    if (body.costPrice !== undefined) data.costPrice = body.costPrice;
    if (body.sellingPrice !== undefined) data.sellingPrice = body.sellingPrice;
    if (body.mrp !== undefined) {
      data.mrp = body.mrp;
    }
    if (body.hsnCode !== undefined) data.hsnCode = body.hsnCode;
    if (body.gstRate !== undefined) data.gstRate = body.gstRate;
    if (body.isActive !== undefined) data.isActive = body.isActive;
    const costTouched = body.costPrice !== undefined || COST_COMPONENTS.some(({ key }) => body[key] !== undefined);
    const mergedBreakdown = readCostBreakdown({ ...product, ...body });
    const actualCost = landedCost(body.costPrice ?? Number(product.costPrice), mergedBreakdown);
    if (costTouched) Object.assign(data, mergedBreakdown);
    // Existing variants, SKUs and barcodes are intentionally not changed when a product is edited,
    // except product MRP, selling price and the actual cost, which are copied to all its SKUs (in one transaction).
    const updated = await prisma.$transaction(async (tx) => {
      if (body.mrp !== undefined) {
        await tx.productVariant.updateMany({ where: { productId: id, deletedAt: null }, data: { mrp: body.mrp } });
      }
      if (body.sellingPrice !== undefined) {
        await tx.productVariant.updateMany({ where: { productId: id, deletedAt: null }, data: { sellingPrice: body.sellingPrice } });
      }
      if (costTouched) {
        await tx.productVariant.updateMany({ where: { productId: id, deletedAt: null }, data: { costPrice: actualCost } });
      }
      return tx.product.update({ where: { id }, data, include: { category: true, manufacturer: true } });
    });
    await auditSafe({ userId: user.id, action: 'PRODUCT_UPDATED', entityType: 'PRODUCT', entityId: id, details: body });
    return NextResponse.json(serialize({ product: updated }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'products.delete' });
    const { id } = await params;
    const product = await prisma.product.findUnique({
      where: { id },
      include: {
        variants: {
          include: {
            balance: true,
            orderItems: { where: { order: { status: { in: ['NEW', 'CONFIRMED', 'PICKING', 'PICKED', 'PACKING', 'PACKED'] } } }, select: { id: true } },
          },
        },
      },
    });
    if (!product || product.deletedAt) throw new ApiError(404, 'Product not found.', 'PRODUCT_NOT_FOUND');
    const withStock = product.variants.some((v) => (v.balance?.onHand ?? 0) !== 0 || (v.balance?.reserved ?? 0) !== 0);
    if (withStock) throw new ApiError(409, 'This product still has stock. Move stock out or adjust it to zero before archiving.', 'PRODUCT_HAS_STOCK');
    const inOpenOrders = product.variants.some((v) => v.orderItems.length > 0);
    if (inOpenOrders) throw new ApiError(409, 'This product is in open orders and cannot be archived.', 'PRODUCT_IN_OPEN_ORDERS');
    await prisma.$transaction([
      prisma.product.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } }),
      prisma.productVariant.updateMany({ where: { productId: id }, data: { deletedAt: new Date(), isActive: false } }),
    ]);
    await auditSafe({ userId: user.id, action: 'PRODUCT_ARCHIVED', entityType: 'PRODUCT', entityId: id, details: { designCode: product.designCode } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
