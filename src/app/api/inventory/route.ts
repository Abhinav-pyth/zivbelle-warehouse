import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError, parseSearchParams } from '@/lib/http';
import { variantInclude } from '@/lib/products';
import { variantPublic } from '@/lib/variant-lookup';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'inventory.read' });
    const q = parseSearchParams(request.url);
    const search = q.get('search').trim();
    const lowStock = q.get('lowStock') === '1';
    const outOfStock = q.get('outOfStock') === '1';
    const page = q.int('page', 1, 1, 100000);
    const pageSize = q.int('pageSize', 50, 1, 500);
    const where: Prisma.ProductVariantWhereInput = {
      deletedAt: null,
      product: { deletedAt: null },
      ...(search
        ? {
            OR: [
              { sku: { contains: search } },
              { barcodeValue: { contains: search } },
              { product: { name: { contains: search } } },
              { product: { designCode: { contains: search } } },
              { location: { OR: [{ code: { contains: search } }, { rack: { contains: search } }, { shelf: { contains: search } }, { bin: { contains: search } }] } },
            ],
          }
        : {}),
    };
    const variants = await prisma.productVariant.findMany({ where, include: variantInclude, orderBy: { sku: 'asc' } });
    let mapped = variants.map(variantPublic).filter((v): v is NonNullable<typeof v> => Boolean(v));
    if (lowStock) mapped = mapped.filter((v) => v.available > 0 && v.available <= v.reorderLevel);
    if (outOfStock) mapped = mapped.filter((v) => v.available <= 0);
    const total = mapped.length;
    const items = mapped.slice((page - 1) * pageSize, page * pageSize);
    return NextResponse.json({ items, total, page, pageSize });
  } catch (error) {
    return jsonError(error);
  }
}
