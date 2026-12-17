import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { getSkuSettings } from '@/lib/products';

/** Master data used by forms. */
export async function GET(request: Request) {
  try {
    await requireApiUser(request);
    const [categories, colours, sizes, locations, channels, suppliers, warehouses, skuRules] = await Promise.all([
      prisma.category.findMany({ orderBy: { name: 'asc' } }),
      prisma.colour.findMany({ orderBy: { name: 'asc' } }),
      prisma.size.findMany({ orderBy: { sortOrder: 'asc' } }),
      prisma.warehouseLocation.findMany({ where: { isActive: true }, include: { warehouse: { select: { code: true, name: true } } }, orderBy: { code: 'asc' } }),
      prisma.salesChannel.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }),
      prisma.supplier.findMany({ where: { deletedAt: null }, orderBy: { name: 'asc' } }),
      prisma.warehouse.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }),
      getSkuSettings(),
    ]);
    return NextResponse.json(serialize({ categories, colours, sizes, locations, channels, suppliers, warehouses, skuRules }));
  } catch (error) {
    return jsonError(error);
  }
}
