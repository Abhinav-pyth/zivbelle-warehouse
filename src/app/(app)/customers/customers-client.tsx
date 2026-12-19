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
import { useSortable } from '@/lib/use-sortable';
import { useSortHeader } from '@/components/ui/table-sort';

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

export function CustomersClient({ initial, canWrite }: { initial: { items: CustomerRow[]; search: string }; canWrite: boolean }) {
  const router = useRouter();
  const [search, setSearch] = React.useState(initial.search);

  function go(term = search) {
    router.push(term.trim() ? `/customers?search=${encodeURIComponent(term.trim())}` : '/customers');
  }

  const { sortKey, sortDir, toggle, sorted } = useSortable(initial.items, 'name', 'asc');
  const SortTh = useSortHeader(sortKey, sortDir, toggle);

  return (
    <div>
      <PageHeader
        title="Customers"
        description="Buyers from your orders. Open a customer to see order history, returns, total spent, notes and follow-ups."
      />
      <Card className="mb-4">
        <CardContent className="px-4 py-3.5">
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); go(); }}>
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, phone, email or city" className="pl-9" aria-label="Search customers" />
            </div>
            <Button type="submit" variant="secondary">Search</Button>
            {search ? <Button type="button" variant="ghost" onClick={() => { setSearch(''); go(''); }}>Clear</Button> : null}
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
                <SortTh k="name" label="Customer" />
                <th>Phone / Email</th>
                <SortTh k="city" label="City" />
                <SortTh k="orderCount" label="Orders" className="text-right" />
                <SortTh k="totalSpent" label="Total spent" className="text-right" />
                <SortTh k="lastOrderDate" label="Last order" />
              </tr>
            </thead>
            <tbody>
              {sorted.map((c) => (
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
      {canWrite ? <p className="mt-3 text-xs text-neutral-500">Open a customer to edit notes and add follow-up tasks.</p> : null}
    </div>
  );
}
