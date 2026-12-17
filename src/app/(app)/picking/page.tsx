import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { orderInclude } from '@/lib/orders';
import { serialize } from '@/lib/utils';
import { PickingClient } from './picking-client';

export const metadata: Metadata = { title: 'Picking & Packing' };
export const dynamic = 'force-dynamic';

export default async function PickingPage({ searchParams }: { searchParams: Promise<{ order?: string; tab?: string }> }) {
  const user = await requirePageUser('orders.read');
  const sp = await searchParams;
  const [pickingOrders, packingOrders] = await Promise.all([
    prisma.order.findMany({ where: { status: { in: ['CONFIRMED', 'PICKING'] } }, orderBy: { orderDate: 'asc' }, take: 100, include: orderInclude }),
    prisma.order.findMany({ where: { status: { in: ['PICKED', 'PACKING'] } }, orderBy: { orderDate: 'asc' }, take: 100, include: orderInclude }),
  ]);
  const requestedOrderId = sp.order ?? '';
  return (
    <PickingClient
      pickingQueue={serialize(pickingOrders)}
      packingQueue={serialize(packingOrders)}
      initialOrderId={requestedOrderId}
      initialTab={sp.tab === 'packing' ? 'packing' : 'picking'}
      permissions={{ pick: can(user.role, 'orders.pick'), pack: can(user.role, 'orders.pack') }}
    />
  );
}
