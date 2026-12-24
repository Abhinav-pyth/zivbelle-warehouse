import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { serialize } from '@/lib/utils';
import { PurchaseOrdersClient } from './purchase-orders-client';

export const metadata: Metadata = { title: 'Purchase Orders' };
export const dynamic = 'force-dynamic';

export default async function PurchaseOrdersPage() {
  const user = await requirePageUser('reorder.read');
  const orders = await prisma.purchaseOrder.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: {
      supplier: { select: { id: true, name: true, phone: true, contactPerson: true } },
      createdBy: { select: { name: true } },
      approvedBy: { select: { name: true } },
      items: { include: { variant: { select: { id: true, sku: true, product: { select: { name: true } }, colour: { select: { name: true } }, size: { select: { label: true } } } } } },
      purchases: { select: { id: true, purchaseNumber: true } },
    },
  });
  const suppliers = await prisma.supplier.findMany({
    where: { deletedAt: null, isActive: true },
    orderBy: { name: 'asc' },
    select: { id: true, name: true },
  });

  return (
    <PurchaseOrdersClient
      initial={serialize(orders)}
      suppliers={serialize(suppliers)}
      canManage={can(user.role, 'reorder.manage')}
      canApprove={can(user.role, 'purchase-orders.approve')}
      canReceive={can(user.role, 'inventory.receive')}
    />
  );
}
