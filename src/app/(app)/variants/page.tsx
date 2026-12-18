import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { variantInclude } from '@/lib/products';
import { variantPublic } from '@/lib/variant-lookup';
import { serialize } from '@/lib/utils';
import { getColours, getLocations, getSizes } from '@/lib/reference-data';
import { VariantsClient } from './variants-client';

export const metadata: Metadata = { title: 'Product Variants' };
export const dynamic = 'force-dynamic';

export default async function VariantsPage({ searchParams }: { searchParams: Promise<{ search?: string; stock?: string; page?: string; categoryId?: string; colourId?: string }> }) {
  const user = await requirePageUser('products.read');
  const sp = await searchParams;
  const search = (sp.search ?? '').trim();
  const stock = sp.stock ?? '';
  const categoryId = sp.categoryId ?? '';
  const colourId = sp.colourId ?? '';
  const page = Math.max(1, Number(sp.page) || 1);
  const pageSize = 50;

  const [variants, products, colours, sizes, locations, categories] = await Promise.all([
    prisma.productVariant.findMany({
      where: {
        deletedAt: null,
        product: { deletedAt: null, ...(categoryId ? { categoryId } : {}) },
        ...(colourId ? { colourId } : {}),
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
      },
      include: variantInclude,
      orderBy: { sku: 'asc' },
    }),
    prisma.product.findMany({ where: { deletedAt: null }, include: { category: { select: { code: true, name: true } } }, orderBy: { name: 'asc' } }),
    getColours(),
    getSizes(),
    getLocations(),
    prisma.category.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
  ]);

  let rows = variants.map(variantPublic).filter((v): v is NonNullable<typeof v> => Boolean(v));
  if (stock === 'low') rows = rows.filter((v) => v.available > 0 && v.available <= v.reorderLevel);
  if (stock === 'out') rows = rows.filter((v) => v.available <= 0);
  const total = rows.length;
  const items = rows.slice((page - 1) * pageSize, page * pageSize);

  return (
    <VariantsClient
      initial={serialize({ items, total, page, pageSize, search, stock, categoryId, colourId })}
      meta={serialize({ products, colours, sizes, locations, categories })}
      canWrite={can(user.role, 'variants.write')}
      canEditSku={user.role === 'ADMIN'}
      canDelete={can(user.role, 'products.delete')}
    />
  );
}
