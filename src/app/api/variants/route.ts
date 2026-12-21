import { NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson, parseSearchParams } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { createVariant, variantInclude } from '@/lib/products';
import { variantPublic } from '@/lib/variant-lookup';
import { auditSafe } from '@/lib/audit';

const variantSchema = z.object({
  productId: z.string().min(1),
  colourId: z.string().min(1),
  sizeId: z.string().min(1),
  sku: z.string().trim().max(50).optional(),
  costPrice: z.number().finite().min(0).optional(),
  sellingPrice: z.number().finite().min(0).optional(),
  mrp: z.number().finite().min(0).optional(),
  weightGrams: z.number().int().min(0).max(100_000).nullable().optional(),
  imageUrl: z.string().trim().max(1000).nullable().optional(),
  reorderLevel: z.number().int().min(0).max(100_000).optional(),
  locationId: z.string().nullable().optional(),
  openingStock: z.number().int().min(0).max(1_000_000).optional(),
  gtin: z.string().trim().regex(/^\d{13}$/, 'GTIN must be 13 digits.').nullable().optional().or(z.literal('')),
});

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'products.read' });
    const q = parseSearchParams(request.url);
    const search = q.get('search').trim();
    const productId = q.get('productId').trim();
    const active = q.get('active');
    const lowStock = q.get('lowStock') === '1';
    const outOfStock = q.get('outOfStock') === '1';
    const page = q.int('page', 1, 1, 100000);
    const pageSize = q.int('pageSize', 50, 1, 500);
    const where: Prisma.ProductVariantWhereInput = {
      deletedAt: null,
      product: { deletedAt: null, ...(active === 'true' ? { isActive: true } : {}) },
      ...(productId ? { productId } : {}),
      ...(active === 'true' ? { isActive: true } : active === 'false' ? { isActive: false } : {}),
      ...(search
        ? {
            OR: [
              { sku: { contains: search, mode: 'insensitive' } },
              { barcodeValue: { contains: search, mode: 'insensitive' } },
              { product: { name: { contains: search, mode: 'insensitive' } } },
              { product: { designCode: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    if (lowStock || outOfStock) {
      const variants = await prisma.productVariant.findMany({ where, include: variantInclude, orderBy: { sku: 'asc' } });
      let mapped = variants.map(variantPublic);
      if (lowStock) mapped = mapped.filter((v) => (v?.available ?? 0) <= (v?.reorderLevel ?? 0) && (v?.available ?? 0) > 0);
      if (outOfStock) mapped = mapped.filter((v) => (v?.available ?? 0) <= 0);
      const total = mapped.length;
      const items = mapped.slice((page - 1) * pageSize, page * pageSize);
      return NextResponse.json({ items, total, page, pageSize });
    }
    const [total, variants] = await Promise.all([
      prisma.productVariant.count({ where }),
      prisma.productVariant.findMany({ where, include: variantInclude, orderBy: { sku: 'asc' }, skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    const items = variants.map(variantPublic);
    return NextResponse.json({ items, total, page, pageSize });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'variants.write' });
    const body = variantSchema.parse(await readJson(request));
    const variant = await createVariant({ ...body, gtin: body.gtin || null }, user);
    await auditSafe({
      userId: user.id,
      action: 'VARIANT_CREATED',
      entityType: 'VARIANT',
      entityId: variant.id,
      details: { sku: variant.sku, productId: variant.productId, openingStock: body.openingStock ?? 0 },
    });
    const full = await prisma.productVariant.findUniqueOrThrow({ where: { id: variant.id }, include: variantInclude });
    return NextResponse.json(serialize({ variant: variantPublic(full) }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
