import type { Metadata } from 'next';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { serialize } from '@/lib/utils';
import { formatLocation } from '@/lib/location';
import { LocationsClient } from './locations-client';

export const metadata: Metadata = { title: 'Rack & Bin Locations' };
export const dynamic = 'force-dynamic';

export default async function LocationsPage({ searchParams }: { searchParams: Promise<{ search?: string; locationId?: string; page?: string }> }) {
  const user = await requirePageUser('inventory.read');
  const sp = await searchParams;
  const search = (sp.search ?? '').trim();
  const locationId = sp.locationId ?? '';
  const page = Math.max(1, Number(sp.page) || 1);
  const pageSize = 50;

  const variantWhere: Prisma.ProductVariantWhereInput = {
    deletedAt: null,
    product: { deletedAt: null },
    ...(locationId === 'unassigned' ? { locationId: null } : locationId ? { locationId } : {}),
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

  const [locations, warehouses, total, variants] = await Promise.all([
    prisma.warehouseLocation.findMany({
      include: { warehouse: { select: { id: true, code: true, name: true } }, _count: { select: { variants: true } } },
      orderBy: [{ warehouse: { code: 'asc' } }, { code: 'asc' }],
    }),
    prisma.warehouse.findMany({ where: { isActive: true }, select: { id: true, code: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.productVariant.count({ where: variantWhere }),
    prisma.productVariant.findMany({
      where: variantWhere,
      include: {
        product: { select: { id: true, name: true, designCode: true } },
        colour: { select: { name: true } },
        size: { select: { label: true } },
        location: { include: { warehouse: { select: { code: true, name: true } } } },
      },
      orderBy: { sku: 'asc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const items = variants.map((v) => ({
    id: v.id,
    sku: v.sku,
    productName: v.product.name,
    designCode: v.product.designCode,
    colour: v.colour.name,
    size: v.size.label,
    locationId: v.locationId,
    location: formatLocation(v.location),
  }));

  return (
    <LocationsClient
      initial={serialize({ items, total, page, pageSize, search, locationId })}
      locations={serialize(locations)}
      warehouses={serialize(warehouses)}
      canManage={can(user.role, 'variants.write')}
    />
  );
}
