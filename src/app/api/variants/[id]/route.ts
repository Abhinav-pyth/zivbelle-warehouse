import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { updateVariant, variantInclude } from '@/lib/products';
import { assertProductCompliance } from '@/lib/product-compliance';
import { variantPublic } from '@/lib/variant-lookup';
import { auditSafe } from '@/lib/audit';

const updateSchema = z.object({
  sku: z.string().trim().max(50).optional(),
  colourId: z.string().min(1).optional(),
  sizeId: z.string().min(1).optional(),
  costPrice: z.number().finite().min(0).optional(),
  sellingPrice: z.number().finite().min(0).optional(),
  mrp: z.number().finite().min(0).optional(),
  weightGrams: z.number().int().min(0).max(100_000).nullable().optional(),
  imageUrl: z.string().trim().max(1000).nullable().optional(),
  reorderLevel: z.number().int().min(0).max(100_000).optional(),
  locationId: z.string().nullable().optional(),
  gtin: z.string().trim().max(14, 'GTIN is too long.').nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiUser(request, { permission: 'products.read' });
    const { id } = await params;
    const variant = await prisma.productVariant.findUnique({ where: { id }, include: variantInclude });
    if (!variant) throw new ApiError(404, 'Variant not found.', 'VARIANT_NOT_FOUND');
    return NextResponse.json(serialize({ variant: variantPublic(variant) }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'variants.write' });
    const { id } = await params;
    const body = updateSchema.parse(await readJson(request));
    if (body.gtin !== undefined) assertProductCompliance({ gtin: body.gtin });
    await updateVariant(id, { ...body, gtin: body.gtin === '' ? null : body.gtin }, user);
    const variant = await prisma.productVariant.findUniqueOrThrow({ where: { id }, include: variantInclude });
    await auditSafe({ userId: user.id, action: 'VARIANT_UPDATED', entityType: 'VARIANT', entityId: id, details: { fields: Object.keys(body), sku: body.sku } });
    return NextResponse.json(serialize({ variant: variantPublic(variant) }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'products.delete' });
    const { id } = await params;
    const variant = await prisma.productVariant.findUnique({
      where: { id },
      include: {
        balance: true,
        orderItems: { where: { order: { status: { in: ['NEW', 'CONFIRMED', 'PICKING', 'PICKED', 'PACKING', 'PACKED'] } } }, select: { id: true } },
      },
    });
    if (!variant || variant.deletedAt) throw new ApiError(404, 'Variant not found.', 'VARIANT_NOT_FOUND');
    if ((variant.balance?.onHand ?? 0) !== 0 || (variant.balance?.reserved ?? 0) !== 0) {
      throw new ApiError(409, 'This SKU still has stock. Move stock out or adjust it to zero before archiving.', 'VARIANT_HAS_STOCK');
    }
    if (variant.orderItems.length > 0) throw new ApiError(409, 'This SKU is in open orders and cannot be archived.', 'VARIANT_IN_OPEN_ORDERS');
    await prisma.productVariant.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
    await auditSafe({ userId: user.id, action: 'VARIANT_ARCHIVED', entityType: 'VARIANT', entityId: id, details: { sku: variant.sku } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
