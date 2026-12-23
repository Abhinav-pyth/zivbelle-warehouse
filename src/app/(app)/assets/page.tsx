import type { Metadata } from 'next';
import { requirePageUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { AssetsClient } from './assets-client';

export const metadata: Metadata = { title: 'Asset Library' };

export default async function AssetsPage() {
  await requirePageUser('qr.manage');
  const [qrCount, activeQrCount, barcodeCount, qrCategoryRows, barcodeCategoryRows] = await Promise.all([
    prisma.qrCode.count(),
    prisma.qrCode.count({ where: { isActive: true } }),
    prisma.barcode.count(),
    prisma.qrCode.findMany({ distinct: ['category'], select: { category: true } }),
    prisma.barcode.findMany({
      where: { variant: { deletedAt: null, product: { deletedAt: null } } },
      distinct: ['variantId'],
      select: { variant: { select: { product: { select: { category: { select: { name: true } } } } } } },
    }),
  ]);

  const qrCategories = qrCategoryRows.map((row) => row.category).filter((value): value is string => Boolean(value)).sort();
  const barcodeCategories = Array.from(new Set(barcodeCategoryRows.map((row) => row.variant.product.category.name))).sort();

  return (
    <AssetsClient
      initialQrCount={qrCount}
      initialActiveQrCount={activeQrCount}
      initialBarcodeCount={barcodeCount}
      initialQrCategories={qrCategories}
      initialBarcodeCategories={barcodeCategories}
    />
  );
}