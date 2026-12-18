import type { Metadata } from 'next';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { serialize } from '@/lib/utils';
import { ManufacturersClient } from './manufacturers-client';

export const metadata: Metadata = { title: 'Manufacturers' };
export const dynamic = 'force-dynamic';

export default async function ManufacturersPage({ searchParams }: { searchParams: Promise<{ search?: string }> }) {
  const user = await requirePageUser('products.read');
  const sp = await searchParams;
  const search = (sp.search ?? '').trim();
  const where: Prisma.ManufacturerWhereInput = {
    deletedAt: null,
    ...(search ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { contactPerson: { contains: search, mode: 'insensitive' } }, { phone: { contains: search } }] } : {}),
  };
  const manufacturers = await prisma.manufacturer.findMany({
    where,
    orderBy: { name: 'asc' },
    include: { _count: { select: { products: { where: { deletedAt: null } } } } },
  });
  const totals = manufacturers.length
    ? await prisma.expense.groupBy({
        by: ['manufacturerId'],
        where: { manufacturerId: { in: manufacturers.map((m) => m.id) } },
        _sum: { amount: true },
      })
    : [];
  const totalMap = new Map(totals.map((t) => [t.manufacturerId, Number(t._sum.amount ?? 0)]));
  const items = manufacturers.map((m) => ({ ...m, totalPaid: totalMap.get(m.id) ?? 0 }));
  return <ManufacturersClient initial={serialize({ items, search })} canWrite={can(user.role, 'products.write')} />;
}
