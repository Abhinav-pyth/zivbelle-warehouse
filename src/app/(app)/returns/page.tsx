import type { Metadata } from 'next';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { returnInclude } from '@/lib/commerce';
import { serialize } from '@/lib/utils';
import { ReturnsClient } from './returns-client';

export const metadata: Metadata = { title: 'Returns' };
export const dynamic = 'force-dynamic';

export default async function ReturnsPage({ searchParams }: { searchParams: Promise<{ status?: string; search?: string }> }) {
  const user = await requirePageUser('returns.read');
  const sp = await searchParams;
  const status = sp.status ?? '';
  const search = (sp.search ?? '').trim();
  const where: Prisma.ReturnWhereInput = {
    ...(status ? { status: status as never } : {}),
    ...(search
      ? {
          OR: [
            { returnNumber: { contains: search, mode: 'insensitive' } },
            { order: { orderNumber: { contains: search, mode: 'insensitive' } } },
            { order: { externalOrderId: { contains: search, mode: 'insensitive' } } },
            { order: { customer: { name: { contains: search, mode: 'insensitive' } } } },
            { order: { customer: { phone: { contains: search } } } },
          ],
        }
      : {}),
  };
  const returns = await prisma.return.findMany({ where, include: returnInclude, orderBy: { createdAt: 'desc' }, take: 100 });
  return (
    <ReturnsClient
      initial={serialize({ items: returns, filters: { status, search } })}
      perms={{ create: can(user.role, 'returns.create'), receive: can(user.role, 'returns.receive'), inspect: can(user.role, 'returns.inspect'), restock: can(user.role, 'returns.restock') }}
    />
  );
}
