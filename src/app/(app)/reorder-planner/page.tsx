import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { serialize } from '@/lib/utils';
import { calculateReorderPlan } from '@/lib/reorder';
import { ReorderPlannerClient } from './reorder-planner-client';

export const metadata: Metadata = { title: 'Smart Reorder Planner' };
export const dynamic = 'force-dynamic';

export default async function ReorderPlannerPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePageUser('reorder.read');
  const sp = await searchParams;
  const get = (key: string) => (Array.isArray(sp[key]) ? sp[key]?.[0] : sp[key]) ?? '';
  const periodRaw = Number(get('period'));
  const periodDays = periodRaw === 60 || periodRaw === 90 ? periodRaw : 30;
  const supplierId = get('supplierId');
  const manufacturerId = get('manufacturerId');
  const categoryId = get('categoryId');
  const colourId = get('colourId');
  const sizeId = get('sizeId');
  const search = get('search').trim();
  const includeDisabled = get('includeDisabled') === '1';

  const [plan, categories, manufacturers, suppliers, colours, sizes] = await Promise.all([
    calculateReorderPlan({ periodDays, supplierId: supplierId || undefined, manufacturerId: manufacturerId || undefined, categoryId: categoryId || undefined, colourId: colourId || undefined, sizeId: sizeId || undefined, search: search || undefined, includeDisabled }),
    prisma.category.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.manufacturer.findMany({ where: { deletedAt: null }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.supplier.findMany({ where: { deletedAt: null }, orderBy: { name: 'asc' }, select: { id: true, name: true, isActive: true } }),
    prisma.colour.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.size.findMany({ orderBy: { label: 'asc' }, select: { id: true, label: true } }),
  ]);

  return (
    <ReorderPlannerClient
      initial={serialize(plan)}
      meta={serialize({ categories, manufacturers, suppliers, colours, sizes })}
      filters={serialize({ periodDays, supplierId, manufacturerId, categoryId, colourId, sizeId, search, includeDisabled })}
      canManage={can(user.role, 'reorder.manage')}
      canApprove={can(user.role, 'purchase-orders.approve')}
    />
  );
}
