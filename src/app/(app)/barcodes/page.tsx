import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { variantInclude } from '@/lib/products';
import { variantPublic } from '@/lib/variant-lookup';
import { serialize } from '@/lib/utils';
import { BarcodeClient } from './barcode-client';

export const metadata: Metadata = { title: 'Barcode Generator' };
export const dynamic = 'force-dynamic';

const PAGE_SIZES = [25, 50, 100];

export default async function BarcodesPage({ searchParams }: { searchParams: Promise<{ search?: string; page?: string; pageSize?: string }> }) {
  await requirePageUser('barcodes.generate');
  const sp = await searchParams;
  const search = (sp.search ?? '').trim();
  const pageSize = PAGE_SIZES.includes(Number(sp.pageSize)) ? Number(sp.pageSize) : 25;
  const page = Math.max(1, Number(sp.page) || 1);
  const where = {
    deletedAt: null, isActive: true, product: { deletedAt: null },
    ...(search
      ? {
          OR: [
            { sku: { contains: search, mode: 'insensitive' as const } },
            { barcodeValue: { contains: search, mode: 'insensitive' as const } },
            { product: { name: { contains: search, mode: 'insensitive' as const } } },
            { product: { designCode: { contains: search, mode: 'insensitive' as const } } },
          ],
        }
      : {}),
  };
  const [total, variants] = await Promise.all([
    prisma.productVariant.count({ where }),
    prisma.productVariant.findMany({
      where,
      include: variantInclude,
      orderBy: { sku: 'asc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  const items = variants.map(variantPublic).filter((v): v is NonNullable<typeof v> => Boolean(v));
  return <BarcodeClient initialItems={serialize(items)} initialSearch={search} initialPage={page} initialPageSize={pageSize} total={total} />;
}