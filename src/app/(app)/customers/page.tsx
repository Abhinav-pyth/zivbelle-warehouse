import type { Metadata } from 'next';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { serialize } from '@/lib/utils';
import { listCustomers } from '@/lib/customers';
import { CustomersClient } from './customers-client';

export const metadata: Metadata = { title: 'Customers' };
export const dynamic = 'force-dynamic';

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ search?: string; page?: string; pageSize?: string }> }) {
  const user = await requirePageUser('customers.read');
  const sp = await searchParams;
  const search = (sp.search ?? '').trim();
  const page = Math.max(1, Number(sp.page) || 1);
  const pageSize = [25, 50, 100].includes(Number(sp.pageSize)) ? Number(sp.pageSize) : 25;
  const result = await listCustomers({ search, page, pageSize });
  return <CustomersClient initial={serialize({ ...result, search })} canWrite={can(user.role, 'customers.write')} />;
}
