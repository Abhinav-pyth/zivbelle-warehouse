'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Search, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/form';
import { EmptyState, PageHeader } from '@/components/ui/feedback';
import { formatCurrency, formatDate } from '@/lib/utils';

interface CustomerRow {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  city: string;
  state: string;
  orderCount: number;
  totalSpent: number;
  lastOrderDate: string | null;
  createdAt: string;
}

interface Initial {
  items: CustomerRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  search?: string;
}

export function CustomersClient({ initial, canWrite }: { initial: Initial; canWrite: boolean }) {
  const router = useRouter();
  const [search, setSearch] = React.useState(initial.search ?? '');
  const pageSize = initial.pageSize;

  function buildUrl(next: { search?: string; page?: number; pageSize?: number }) {
    const params = new URLSearchParams();
    const s = next.search ?? search;
    if (s.trim()) params.set('search', s.trim());
    params.set('page', String(next.page ?? 1));
    params.set('pageSize', String(next.pageSize ?? pageSize));
    return `/customers?${params.toString()}`;
  }

  function go(term = search, page = 1) {
    router.push(buildUrl({ search: term, page, pageSize }));
  }

  const totalSpent = initial.items.reduce((sum, c) => sum + Number(c.totalSpent), 0);

  return (
    <div>
      <PageHeader
        title="Customers"
        description="Buyers from your orders. Open a customer to see order history, returns, total spent, notes and follow-ups."
      />

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Card><CardContent className="px-4 py-3.5"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Customers</p><p className="mt-1 text-2xl font-bold text-ink">{initial.total}</p><p className="text-xs text-neutral-500">Matching this search</p></CardContent></Card>
        <Card><CardContent className="px-4 py-3.5"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">This page</p><p className="mt-1 text-2xl font-bold text-ink">{initial.items.length}</p><p className="text-xs text-neutral-500">Page {initial.page} of {Math.max(1, initial.totalPages)}</p></CardContent></Card>
        <Card><CardContent className="px-4 py-3.5"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Spent (page)</p><p className="mt-1 text-2xl font-bold text-ink">{formatCurrency(totalSpent)}</p><p className="text-xs text-neutral-500">Non-cancelled orders</p></CardContent></Card>
      </div>

      <Card className="mb-4">
        <CardContent className="px-4 py-3.5">
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); go(search, 1); }}>
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, phone, email or city" className="pl-9" aria-label="Search customers" />
            </div>
            <select
              className="rounded-lg border border-neutral-200 px-3 py-2 text-sm"
              value={pageSize}
              onChange={(e) => router.push(buildUrl({ search, page: 1, pageSize: Number(e.target.value) }))}
              aria-label="Page size"
            >
              <option value={25}>25 per page</option>
              <option value={50}>50 per page</option>
              <option value={100}>100 per page</option>
            </select>
            <Button type="submit" variant="secondary">Search</Button>
            {search ? <Button type="button" variant="ghost" onClick={() => { setSearch(''); go('', 1); }}>Clear</Button> : null}
          </form>
        </CardContent>
      </Card>

      <div className="table-wrap">
        {initial.items.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No customers found"
            description={initial.search ? 'Try another search.' : 'Customers are created automatically when you add an order.'}
          />
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Phone / Email</th>
                <th>City</th>
                <th className="text-right">Orders</th>
                <th className="text-right">Total spent</th>
                <th>Last order</th>
              </tr>
            </thead>
            <tbody>
              {initial.items.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link href={`/customers/${c.id}`} className="font-semibold text-ink hover:underline">{c.name}</Link>
                  </td>
                  <td className="text-xs">{c.phone}<br /><span className="text-neutral-500">{c.email ?? ''}</span></td>
                  <td className="text-sm">{c.city}<span className="text-neutral-400"> · {c.state}</span></td>
                  <td className="text-right tabular-nums">{c.orderCount}</td>
                  <td className="text-right tabular-nums font-semibold">{formatCurrency(c.totalSpent)}</td>
                  <td className="text-sm">{c.lastOrderDate ? formatDate(c.lastOrderDate) : <span className="text-neutral-400">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {initial.totalPages > 1 ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-neutral-500">
            Showing {(initial.page - 1) * initial.pageSize + 1}–{Math.min(initial.page * initial.pageSize, initial.total)} of {initial.total}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={initial.page <= 1}
              onClick={() => router.push(buildUrl({ search, page: initial.page - 1, pageSize }))}
            >
              Previous
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={initial.page >= initial.totalPages}
              onClick={() => router.push(buildUrl({ search, page: initial.page + 1, pageSize }))}
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}

      {canWrite ? <p className="mt-3 text-xs text-neutral-500">Open a customer to edit notes and add follow-up tasks.</p> : null}
    </div>
  );
}
