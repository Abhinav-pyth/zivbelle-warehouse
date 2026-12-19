import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { serialize, formatCurrency, formatDate } from '@/lib/utils';
import { getCustomer360 } from '@/lib/customers';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CustomerActions } from './customer-actions';

export const metadata: Metadata = { title: 'Customer detail' };
export const dynamic = 'force-dynamic';

export default async function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser('customers.read');
  const { id } = await params;
  const data = await getCustomer360(id);
  if (!data) notFound();
  const c = serialize(data);
  const customer = c.customer;

  return (
    <div>
      <div className="mb-4">
        <Link href="/customers" className="text-sm font-semibold text-neutral-600 hover:underline">← Customers</Link>
      </div>

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-ink">{customer.name}</h1>
          <p className="mt-1 text-sm text-neutral-600">{customer.phone}{customer.email ? ` · ${customer.email}` : ''}</p>
          <p className="mt-1 text-sm text-neutral-500">
            {customer.addressLine1}{customer.addressLine2 ? `, ${customer.addressLine2}` : ''}, {customer.city}, {customer.state} {customer.pincode}, {customer.country}
          </p>
          <p className="mt-1 text-xs text-neutral-500">Customer since {formatDate(customer.createdAt, true)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant="neutral">{c.summary.orderCount} order(s)</Badge>
          <Badge variant="success">{formatCurrency(c.summary.totalSpent)} spent</Badge>
          {c.summary.returnCount > 0 ? <Badge variant="warning">{c.summary.returnCount} return(s)</Badge> : null}
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card><CardContent className="px-4 py-3.5"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Orders</p><p className="mt-1 text-2xl font-bold text-ink">{c.summary.orderCount}</p><p className="text-xs text-neutral-500">{c.summary.activeOrderCount} not cancelled</p></CardContent></Card>
        <Card><CardContent className="px-4 py-3.5"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Total spent</p><p className="mt-1 text-2xl font-bold text-ink">{formatCurrency(c.summary.totalSpent)}</p><p className="text-xs text-neutral-500">Cancelled orders excluded</p></CardContent></Card>
        <Card><CardContent className="px-4 py-3.5"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Returns</p><p className="mt-1 text-2xl font-bold text-ink">{c.summary.returnCount}</p><p className="text-xs text-neutral-500">All return requests</p></CardContent></Card>
        <Card><CardContent className="px-4 py-3.5"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Last order</p><p className="mt-1 text-lg font-bold text-ink">{c.summary.lastOrderDate ? formatDate(c.summary.lastOrderDate) : '—'}</p></CardContent></Card>
      </div>

      <CustomerActions customerId={customer.id} notes={customer.notes} followUps={c.followUps} canWrite={can(user.role, 'customers.write')} />

      <Card className="mb-5">
        <CardHeader>
          <CardTitle>Order history</CardTitle>
          <CardDescription>All orders placed by this customer, newest first.</CardDescription>
        </CardHeader>
        <CardContent>
          {c.orders.length === 0 ? <p className="text-sm text-neutral-500">No orders yet.</p> : (
            <div className="overflow-x-auto rounded-xl border border-neutral-200">
              <table className="data-table w-full">
                <thead><tr><th>Order</th><th>Date</th><th>Channel</th><th>Status</th><th>Payment</th><th className="text-right">Items</th><th className="text-right">Total</th></tr></thead>
                <tbody>
                  {c.orders.map((o) => (
                    <tr key={o.id}>
                      <td><Link href={`/orders?search=${encodeURIComponent(o.orderNumber)}`} className="font-mono text-xs font-bold hover:underline">{o.orderNumber}</Link></td>
                      <td className="text-sm">{formatDate(o.orderDate)}</td>
                      <td className="text-sm">{o.channel.name}</td>
                      <td><Badge variant={statusVariant(o.status)}>{o.status}</Badge></td>
                      <td><Badge variant={statusVariant(o.paymentStatus)}>{o.paymentStatus}</Badge></td>
                      <td className="text-right tabular-nums">{o._count.items}</td>
                      <td className="text-right tabular-nums font-semibold">{formatCurrency(o.totalAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Returns</CardTitle>
          <CardDescription>Return requests linked to orders for this customer.</CardDescription>
        </CardHeader>
        <CardContent>
          {c.returns.length === 0 ? <p className="text-sm text-neutral-500">No returns.</p> : (
            <div className="overflow-x-auto rounded-xl border border-neutral-200">
              <table className="data-table w-full">
                <thead><tr><th>Return</th><th>Order</th><th>Date</th><th>Status</th><th>Reason</th></tr></thead>
                <tbody>
                  {c.returns.map((r) => (
                    <tr key={r.id}>
                      <td><Link href={`/returns?search=${encodeURIComponent(r.returnNumber)}`} className="font-mono text-xs font-bold hover:underline">{r.returnNumber}</Link></td>
                      <td><Link href={`/orders?search=${encodeURIComponent(r.orderNumber)}`} className="font-mono text-xs hover:underline">{r.orderNumber}</Link></td>
                      <td className="text-sm">{formatDate(r.createdAt)}</td>
                      <td><Badge variant={statusVariant(r.status)}>{r.status}</Badge></td>
                      <td className="max-w-[320px] text-sm text-neutral-600">{r.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
