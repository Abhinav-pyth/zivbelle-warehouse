import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { variantInclude } from '@/lib/products';
import { variantPublic } from '@/lib/variant-lookup';
import { serialize } from '@/lib/utils';
import { BarcodeClient } from './barcode-client';

export const metadata: Metadata = { title: 'Barcode Generator' };
export const dynamic = 'force-dynamic';

export default async function BarcodesPage({ searchParams }: { searchParams: Promise<{ search?: string }> }) {
  await requirePageUser('barcodes.generate');
  const sp = await searchParams;
  const search = (sp.search ?? '').trim();
  const variants = await prisma.productVariant.findMany({
    where: {
      deletedAt: null, isActive: true, product: { deletedAt: null },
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
    take: 100,
  });
  const items = variants.map(variantPublic).filter((v): v is NonNullable<typeof v> => Boolean(v));
  return <BarcodeClient initialItems={serialize(items)} initialSearch={search} />;
}
