import { NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson, parseSearchParams } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { createProduct } from '@/lib/products';
import { assertProductCompliance } from '@/lib/product-compliance';
import { auditSafe } from '@/lib/audit';

const money = z.number().finite().min(0).max(10_000_000);
const variantSchema = z.object({
  colourId: z.string().min(1),
  sizeId: z.string().min(1),
  sku: z.string().trim().max(50).optional(),
  costPrice: money.optional(),
  sellingPrice: money.optional(),
  mrp: money.optional(),
  weightGrams: z.number().int().min(0).max(100_000).nullable().optional(),
  imageUrl: z.string().trim().max(1000).nullable().optional(),
  reorderLevel: z.number().int().min(0).max(100_000).optional(),
  locationId: z.string().nullable().optional(),
  openingStock: z.number().int('Opening stock must be a whole number.').min(0, 'Opening stock cannot be negative.').max(1_000_000).optional(),
  gtin: z.string().trim().max(14).nullable().optional(),
});

const createSchema = z.object({
  name: z.string().trim().min(2).max(150),
  designCode: z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Design code can use letters, numbers, dash and underscore.'),
  categoryId: z.string().min(1),
  manufacturerId: z.string().nullable().optional(),
  brand: z.string().trim().max(80).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  imageUrl: z.string().trim().max(1000).nullable().optional(),
  costPrice: money,
  sellingPrice: money,
  mrp: money,
  hsnCode: z.string().trim().min(1, 'HSN code is required.').max(8, 'HSN code is too long.'),
  gstRate: z.number().finite().min(0, 'GST rate cannot be negative.').max(28, 'GST rate cannot be more than 28 percent.'),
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
  variants: z.array(variantSchema).max(500).optional(),
});

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'products.read' });
    const q = parseSearchParams(request.url);
    const search = q.get('search').trim();
    const categoryId = q.get('categoryId');
    const manufacturerId = q.get('manufacturerId');
    const active = q.get('active');
    const page = q.int('page', 1, 1, 100000);
    const pageSize = q.int('pageSize', 25, 1, 100);
    const where: Prisma.ProductWhereInput = {
      ...(q.get('includeArchived') === '1' ? {} : { deletedAt: null }),
      ...(categoryId ? { categoryId } : {}),
      ...(manufacturerId ? { manufacturerId } : {}),
      ...(active === 'true' ? { isActive: true } : active === 'false' ? { isActive: false } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search } },
              { designCode: { contains: search } },
              { productCode: { contains: search } },
              { variants: { some: { sku: { contains: search } } } },
            ],
          }
        : {}),
    };
    const [total, products] = await Promise.all([
      prisma.product.count({ where }),
      prisma.product.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          category: true,
          manufacturer: true,
          variants: { where: { deletedAt: null }, select: { id: true, isActive: true, balance: { select: { onHand: true, reserved: true, damaged: true } } } },
        },
      }),
    ]);
    const items = products.map((p) => ({
      ...p,
      variantCount: p.variants.length,
      activeVariantCount: p.variants.filter((v) => v.isActive).length,
      totalStock: p.variants.reduce((s, v) => s + (v.balance?.onHand ?? 0), 0),
      availableStock: p.variants.reduce((s, v) => s + ((v.balance?.onHand ?? 0) - (v.balance?.reserved ?? 0)), 0),
      variants: undefined,
    }));
    return NextResponse.json(serialize({ items, total, page, pageSize }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'products.write' });
    const body = createSchema.parse(await readJson(request));
    assertProductCompliance({
      hsnCode: body.hsnCode,
      gstRate: body.gstRate,
      mrp: body.mrp,
      sellingPrice: body.sellingPrice,
    });
    const product = await createProduct(body, user);
    await auditSafe({
      userId: user.id,
      action: 'PRODUCT_CREATED',
      entityType: 'PRODUCT',
      entityId: product.id,
      details: { productCode: product.productCode, designCode: product.designCode, variantCount: body.variants?.length ?? 0 },
    });
    return NextResponse.json(serialize({ product }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
