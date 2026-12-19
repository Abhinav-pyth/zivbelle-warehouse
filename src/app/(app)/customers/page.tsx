import type { Metadata } from 'next';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { serialize } from '@/lib/utils';
import { listCustomers } from '@/lib/customers';
import { CustomersClient } from './customers-client';

export const metadata: Metadata = { title: 'Customers' };
export const dynamic = 'force-dynamic';

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ search?: string }> }) {
  const user = await requirePageUser('customers.read');
  const sp = await searchParams;
  const search = (sp.search ?? '').trim();
  const items = await listCustomers(search);
  return <CustomersClient initial={serialize({ items, search })} canWrite={can(user.role, 'customers.write')} />;
}
