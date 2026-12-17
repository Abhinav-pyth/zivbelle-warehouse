import type { Metadata } from 'next';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { orderInclude } from '@/lib/orders';
import { serialize } from '@/lib/utils';
import { OrdersClient } from './orders-client';

export const metadata: Metadata = { title: 'Orders' };
export const dynamic = 'force-dynamic';

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ search?: string; status?: string; channelId?: string; from?: string; to?: string; page?: string }> }) {
  const user = await requirePageUser('orders.read');
  const sp = await searchParams;
  const search = (sp.search ?? '').trim();
  const status = sp.status ?? '';
  const channelId = sp.channelId ?? '';
  const from = sp.from ?? '';
  const to = sp.to ?? '';
  const page = Math.max(1, Number(sp.page) || 1);
  const pageSize = 25;

  const where: Prisma.OrderWhereInput = {
    ...(status ? { status: status as never } : {}),
    ...(channelId ? { channelId } : {}),
    ...(from || to
      ? { orderDate: { ...(from ? { gte: new Date(`${from}T00:00:00.000Z`) } : {}), ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}) } }
      : {}),
    ...(search
      ? {
          OR: [
            { orderNumber: { contains: search, mode: 'insensitive' } },
            { externalOrderId: { contains: search, mode: 'insensitive' } },
            { awbNumber: { contains: search, mode: 'insensitive' } },
            { customer: { name: { contains: search, mode: 'insensitive' } } },
            { customer: { phone: { contains: search } } },
          ],
        }
      : {}),
  };

  const canMoney = can(user.role, 'reports.financial');
  const [total, orders, channels, variants, bankAccounts] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({ where, orderBy: { orderDate: 'desc' }, skip: (page - 1) * pageSize, take: pageSize, include: orderInclude }),
    prisma.salesChannel.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, code: true, name: true, requiresExternalId: true } }),
    prisma.productVariant.findMany({
      where: { deletedAt: null, isActive: true, product: { deletedAt: null, isActive: true } },
      orderBy: { sku: 'asc' }, take: 1000,
      select: { id: true, sku: true, sellingPrice: true, product: { select: { name: true } }, colour: { select: { name: true } }, size: { select: { label: true } }, balance: { select: { onHand: true, reserved: true } } },
    }),
    canMoney
      ? prisma.bankAccount.findMany({ orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }], select: { id: true, bankName: true, accountNumber: true, isPrimary: true } })
      : Promise.resolve([]),
  ]);

  const variantOptions = variants.map((v) => ({ id: v.id, sku: v.sku, sellingPrice: Number(v.sellingPrice), available: (v.balance?.onHand ?? 0) - (v.balance?.reserved ?? 0), label: `${v.product.name} · ${v.colour.name} / ${v.size.label}` }));

  return (
    <OrdersClient
      initial={serialize({ items: orders, total, page, pageSize, filters: { search, status, channelId, from, to } })}
      channels={channels}
      variants={variantOptions}
      bankAccounts={bankAccounts}
      perms={{ write: can(user.role, 'orders.write'), reserve: can(user.role, 'orders.pick'), pick: can(user.role, 'orders.pick'), pack: can(user.role, 'orders.pack'), dispatch: can(user.role, 'orders.dispatch'), cancel: can(user.role, 'orders.cancel'), money: canMoney }}
    />
  );
}
