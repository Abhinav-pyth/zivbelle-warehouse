import type { Metadata } from 'next';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { serialize } from '@/lib/utils';
import { SuppliersClient } from './suppliers-client';

export const metadata: Metadata = { title: 'Suppliers' };
export const dynamic = 'force-dynamic';

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<{ search?: string }> }) {
  const user = await requirePageUser('suppliers.read');
  const sp = await searchParams;
  const search = (sp.search ?? '').trim();
  const where: Prisma.SupplierWhereInput = {
    deletedAt: null,
    ...(search ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { contactPerson: { contains: search, mode: 'insensitive' } }, { phone: { contains: search } }, { gstin: { contains: search, mode: 'insensitive' } }] } : {}),
  };
  const suppliers = await prisma.supplier.findMany({ where, orderBy: { name: 'asc' }, include: { _count: { select: { purchases: true } } } });
  return <SuppliersClient initial={serialize({ items: suppliers, search })} canWrite={can(user.role, 'suppliers.write')} />;
}
