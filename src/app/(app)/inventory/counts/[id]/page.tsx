import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { countInclude } from '@/lib/commerce';
import { serialize } from '@/lib/utils';
import { StockCountClient } from './count-client';

export const metadata: Metadata = { title: 'Stock Count' };
export const dynamic = 'force-dynamic';

export default async function StockCountPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser('inventory.read');
  const { id } = await params;
  const count = await prisma.stockCount.findUnique({ where: { id }, include: countInclude });
  if (!count) notFound();
  return <StockCountClient initial={serialize(count)} canApprove={user.role === 'ADMIN'} canCount={can(user.role, 'inventory.count')} />;
}
