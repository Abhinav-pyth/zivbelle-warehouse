import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { permissionsFor } from '@/lib/permissions';
import { serialize } from '@/lib/utils';
import { getSuppliers } from '@/lib/reference-data';
import { ScannerClient } from './scanner-client';

export const metadata: Metadata = { title: 'Barcode Scanner' };
export const dynamic = 'force-dynamic';

export default async function ScannerPage() {
  const user = await requirePageUser('products.read');
  const [suppliers, draftCounts] = await Promise.all([
    getSuppliers(),
    prisma.stockCount.findMany({ where: { status: 'DRAFT' }, select: { id: true, countNumber: true, warehouse: { select: { name: true } }, _count: { select: { items: true } } }, orderBy: { createdAt: 'desc' }, take: 20 }),
  ]);
  return (
    <ScannerClient
      suppliers={serialize(suppliers)}
      draftCounts={serialize(draftCounts)}
      permissions={permissionsFor(user.role)}
    />
  );
}
