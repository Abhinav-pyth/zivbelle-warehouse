import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { serialize } from '@/lib/utils';
import { listInvoices } from '@/lib/invoices';
import { InvoicesClient } from './invoices-client';

export const metadata: Metadata = { title: 'Invoices' };
export const dynamic = 'force-dynamic';

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ search?: string; state?: string }> }) {
  await requirePageUser('reports.financial');
  const sp = await searchParams;
  const search = (sp.search ?? '').trim();
  const state = (sp.state ?? '').trim().toUpperCase();
  const [data, customers] = await Promise.all([
    listInvoices({ search, state }),
    prisma.customer.findMany({
      orderBy: { name: 'asc' },
      take: 500,
      select: { id: true, name: true, phone: true, email: true, addressLine1: true, addressLine2: true, city: true, state: true, pincode: true },
    }),
  ]);
  return (
    <InvoicesClient
      initial={serialize({ items: data.items, summary: data.summary, search, state })}
      customers={serialize(customers)}
    />
  );
}
