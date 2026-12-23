import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'barcodes.generate' });
    const url = new URL(request.url);
    const search = (url.searchParams.get('search') ?? '').trim();
    const category = url.searchParams.get('category') ?? '';
    const format = url.searchParams.get('format') ?? '';
    const page = Math.max(1, Number(url.searchParams.get('page') || '1'));
    const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') || '12')));

    const conditions: Record<string, unknown>[] = [
      { variant: { deletedAt: null, product: { deletedAt: null } } },
    ];
    if (search) {
      conditions.push({
        OR: [
          { value: { contains: search, mode: 'insensitive' } },
          { variant: { sku: { contains: search, mode: 'insensitive' } } },
          { variant: { barcodeValue: { contains: search, mode: 'insensitive' } } },
          { variant: { product: { name: { contains: search, mode: 'insensitive' } } } },
          { variant: { product: { designCode: { contains: search, mode: 'insensitive' } } } },
        ],
      });
    }
    if (category && category !== 'all') {
      conditions.push({ variant: { product: { category: { name: category } } } });
    }
    if (format && format !== 'all') conditions.push({ format });
    const where = { AND: conditions };

    const [total, rows, categoryRows] = await Promise.all([
      prisma.barcode.count({ where }),
      prisma.barcode.findMany({
        where,
        orderBy: { generatedAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          variant: {
            include: {
              product: { include: { category: true } },
              colour: true,
              size: true,
            },
          },
        },
      }),
      prisma.barcode.findMany({
        where: { variant: { deletedAt: null, product: { deletedAt: null } } },
        distinct: ['variantId'],
        select: { variant: { select: { product: { select: { category: { select: { name: true } } } } } } },
      }),
    ]);

    const items = rows.map((row) => ({
      id: row.id,
      format: row.format,
      value: row.value,
      sku: row.variant.sku,
      productName: row.variant.product.name,
      designCode: row.variant.product.designCode,
      categoryName: row.variant.product.category.name,
      colour: row.variant.colour.name,
      size: row.variant.size.label,
      printCount: row.printCount,
      lastPrintedAt: row.lastPrintedAt,
      generatedAt: row.generatedAt,
      previewUrl: `/api/barcodes/${encodeURIComponent(row.variant.sku)}?symbology=${row.format}&output=png`,
      svgUrl: `/api/barcodes/${encodeURIComponent(row.variant.sku)}?symbology=${row.format}&output=svg`,
      pdfUrl: row.format === 'CODE128' ? `/api/barcodes/${encodeURIComponent(row.variant.sku)}?symbology=${row.format}&output=pdf` : null,
      variantId: row.variantId,
    }));

    const categories = Array.from(new Set(categoryRows.map((row) => row.variant.product.category.name))).sort();
    return NextResponse.json({ total, page, pageSize, items, categories });
  } catch (error) {
    return jsonError(error);
  }
}