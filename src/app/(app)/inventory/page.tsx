import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { variantInclude } from '@/lib/products';
import { variantPublic } from '@/lib/variant-lookup';
import { serialize } from '@/lib/utils';
import { InventoryClient } from './inventory-client';

export const metadata: Metadata = { title: 'Inventory' };
export const dynamic = 'force-dynamic';

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ search?: string; filter?: string; page?: string; categoryId?: string; colourId?: string }> }) {
  const user = await requirePageUser('inventory.read');
  const sp = await searchParams;
  const search = (sp.search ?? '').trim();
  const filter = sp.filter ?? '';
  const categoryId = sp.categoryId ?? '';
  const colourId = sp.colourId ?? '';
  const page = Math.max(1, Number(sp.page) || 1);
  const pageSize = 50;

  const [variants, counts, categories, colours, locations] = await Promise.all([
    prisma.productVariant.findMany({
      where: {
        deletedAt: null, product: { deletedAt: null },
        ...(categoryId ? { product: { categoryId, deletedAt: null } } : {}),
        ...(colourId ? { colourId } : {}),
        ...(search
          ? {
              OR: [
                { sku: { contains: search, mode: 'insensitive' } },
                { barcodeValue: { contains: search, mode: 'insensitive' } },
                { product: { name: { contains: search, mode: 'insensitive' } } },
                { product: { designCode: { contains: search, mode: 'insensitive' } } },
                { location: { OR: [{ code: { contains: search, mode: 'insensitive' } }, { rack: { contains: search, mode: 'insensitive' } }, { shelf: { contains: search, mode: 'insensitive' } }, { bin: { contains: search, mode: 'insensitive' } }] } },
              ],
            }
          : {}),
      },
      include: variantInclude,
      orderBy: { sku: 'asc' },
    }),
    prisma.stockCount.findMany({
      orderBy: { createdAt: 'desc' }, take: 25,
      include: { warehouse: { select: { name: true, code: true } }, createdBy: { select: { name: true } }, approvedBy: { select: { name: true } }, _count: { select: { items: true } } },
    }),
    prisma.category.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.colour.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.warehouseLocation.findMany({ where: { isActive: true }, include: { warehouse: { select: { code: true, name: true } } }, orderBy: { code: 'asc' } }),
  ]);

  let rows = variants.map(variantPublic).filter((v): v is NonNullable<typeof v> => Boolean(v));
  if (filter === 'low') rows = rows.filter((v) => v.available > 0 && v.available <= v.reorderLevel);
  if (filter === 'out') rows = rows.filter((v) => v.available <= 0);
  const total = rows.length;
  const items = rows.slice((page - 1) * pageSize, page * pageSize);

  return (
    <InventoryClient
      initial={serialize({ items, total, page, pageSize, search, filter, categoryId, colourId })}
      counts={serialize(counts)}
      meta={serialize({ categories, colours, locations })}
      canStockOut={can(user.role, 'inventory.stockout')}
      canAdjust={user.role === 'ADMIN'}
      canCount={can(user.role, 'inventory.count')}
      canTransfer={can(user.role, 'inventory.adjust')}
    />
  );
}
