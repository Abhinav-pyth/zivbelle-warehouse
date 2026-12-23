import type { Metadata } from 'next';
import { requirePageUser } from '@/lib/auth';
import { serialize } from '@/lib/utils';
import { listInvoices } from '@/lib/invoices';
import { InvoicesClient } from './invoices-client';

export const metadata: Metadata = { title: 'Invoices' };
export const dynamic = 'force-dynamic';

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ search?: string; state?: string; page?: string; pageSize?: string; invoice?: string }> }) {
  await requirePageUser('reports.financial');
  const sp = await searchParams;
  const search = (sp.search ?? '').trim();
  const state = (sp.state ?? '').trim().toUpperCase();
  const page = Math.max(1, Number(sp.page) || 1);
  const pageSize = [25, 50, 100].includes(Number(sp.pageSize)) ? Number(sp.pageSize) : 25;
  const data = await listInvoices({ search, state, page, pageSize });
  return <InvoicesClient initial={serialize({ ...data, search, state, page, pageSize })} initialInvoiceId={(sp.invoice ?? '').trim()} />;
}
