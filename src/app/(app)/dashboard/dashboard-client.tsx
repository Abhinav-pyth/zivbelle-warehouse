'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle, Boxes, CalendarDays, Check, ClipboardCheck, Layers, Package, PackageCheck, PackageX,
  RotateCcw, ShoppingCart, Truck, Warehouse,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import type { DashboardData } from '@/lib/dashboard';
import { formatCurrency, formatDate } from '@/lib/utils';

const DashboardCharts = dynamic(() => import('./dashboard-charts').then((m) => m.DashboardCharts), {
  ssr: false,
  loading: () => <div className="h-64 animate-pulse rounded-2xl border border-neutral-200 bg-white" />,
});

function StatCard({ label, value, hint, icon: Icon, href, tone = 'default' }: { label: string; value: string | number; hint?: string; icon: React.ComponentType<{ className?: string }>; href?: string; tone?: 'default' | 'warning' | 'danger' | 'success' }) {
  const toneClass = tone === 'warning' ? 'text-amber-600' : tone === 'danger' ? 'text-red-600' : tone === 'success' ? 'text-emerald-600' : 'text-neutral-500';
  const inner = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{label}</p>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-neutral-50"><Icon className={`h-4 w-4 ${toneClass}`} /></span>
      </div>
      <p className="mt-1 text-[26px] font-bold leading-tight tracking-tight text-ink">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-neutral-500">{hint}</p> : null}
    </>
  );
  return href ? (
    <Link href={href} className="group rounded-2xl border border-neutral-200/90 bg-white p-4 shadow-card transition-all hover:-translate-y-0.5 hover:border-neutral-300 hover:shadow-md">{inner}</Link>
  ) : (
    <div className="rounded-2xl border border-neutral-200/90 bg-white p-4 shadow-card">{inner}</div>
  );
}

export function DashboardClient({ user, data, denied, announcement, includeFinancial = false }: { user: { name: string; roleName: string; role?: string }; data: DashboardData; denied?: boolean; announcement?: string; includeFinancial?: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [from, setFrom] = React.useState(data.range.from);
  const [to, setTo] = React.useState(data.range.to);
  const [busy, setBusy] = React.useState(false);
  const m = data.metrics;

  function applyRange(f: string, t: string) {
    setBusy(true);
    router.push(`/dashboard?from=${encodeURIComponent(f)}&to=${encodeURIComponent(t)}`);
  }
  React.useEffect(() => { setBusy(false); }, [data.range.from, data.range.to]);

  async function completeFollowUp(id: string) {
    try {
      await apiFetch(`/api/followups/${id}`, { method: 'PATCH', json: { status: 'DONE' } });
      toast('Follow-up completed.', 'success');
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not update follow-up.', 'error');
    }
  }

  function quick(days: number) {
    const end = new Date();
    const start = new Date(end.getTime() - (days - 1) * 86400000);
    const f = start.toISOString().slice(0, 10);
    const t = end.toISOString().slice(0, 10);
    setFrom(f); setTo(t); applyRange(f, t);
  }

  return (
    <div>
      <div data-tour="dashboard-header">
      <PageHeader
        title={`Good to see you, ${user.name.split(' ')[0]}`}
        description="Live warehouse position, today's workload and stock movement trends."
      />
      </div>
      {denied ? <Alert variant="warning" className="mb-5" title="Access denied">Your role does not allow that page. You were returned to the dashboard.</Alert> : null}
      {announcement ? <Alert variant="info" className="mb-5" title="Notice">{announcement}</Alert> : null}
      <Card className="mb-5">
        <CardContent className="flex flex-wrap gap-2 px-4 py-3">
          {user.role === 'ADMIN' ? <>
            <Link href="/reports"><Button size="sm" variant="secondary">Reports</Button></Link>
            <Link href="/inventory"><Button size="sm" variant="secondary">Inventory</Button></Link>
            <Link href="/orders"><Button size="sm" variant="secondary">Orders</Button></Link>
            <Link href="/settings"><Button size="sm" variant="secondary">Settings</Button></Link>
          </> : null}
          {user.role === 'WAREHOUSE_MANAGER' ? <>
            <Link href="/stock-in"><Button size="sm" variant="secondary">Receive stock</Button></Link>
            <Link href="/inventory"><Button size="sm" variant="secondary">Inventory</Button></Link>
            <Link href="/orders"><Button size="sm" variant="secondary">Pending orders</Button></Link>
            <Link href="/returns"><Button size="sm" variant="secondary">Returns</Button></Link>
            <Link href="/shipping"><Button size="sm" variant="secondary">Dispatch</Button></Link>
          </> : null}
          {user.role === 'WAREHOUSE_STAFF' ? <>
            <Link href="/scanner"><Button size="sm" variant="secondary">Scan barcode</Button></Link>
            <Link href="/stock-in"><Button size="sm" variant="secondary">Receive stock</Button></Link>
            <Link href="/picking"><Button size="sm" variant="secondary">Picking & packing</Button></Link>
            <Link href="/inventory"><Button size="sm" variant="secondary">Inventory</Button></Link>
          </> : null}
          {user.role === 'ACCOUNTANT' ? <>
            <Link href="/invoices"><Button size="sm" variant="secondary">Sales invoices</Button></Link>
            <Link href="/gst-invoices"><Button size="sm" variant="secondary">GST documents</Button></Link>
            <Link href="/accounts"><Button size="sm" variant="secondary">Accounts</Button></Link>
            <Link href="/reports"><Button size="sm" variant="secondary">Reports</Button></Link>
          </> : null}
        </CardContent>
      </Card>
      {data.lowStockItems.length + data.stuckOrders.length + data.followUpsDueToday.length > 0 ? (
        <Alert variant="warning" className="mb-5" title="Needs attention">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {data.metrics.followUpsDueToday > 0 ? <span><strong>{data.metrics.followUpsDueToday}</strong> customer follow-up(s) are due today or overdue.</span> : null}
            {data.lowStockItems.length > 0 ? <span><strong>{data.lowStockItems.length}</strong> low-stock SKU(s) need a reorder.</span> : null}
            {data.stuckOrders.length > 0 ? <span><strong>{data.stuckOrders.length}</strong> order(s) are stuck and need action.</span> : null}
            <a href="#alerts" className="font-semibold underline underline-offset-2">Open alerts</a>
          </div>
        </Alert>
      ) : null}

      <Card className="mb-5">
        <CardContent className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-wrap items-end gap-2.5">
            <div>
              <label htmlFor="dash-from" className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-neutral-500">From</label>
              <Input id="dash-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-[150px]" />
            </div>
            <div>
              <label htmlFor="dash-to" className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-neutral-500">To</label>
              <Input id="dash-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-[150px]" />
            </div>
            <Button size="sm" className="h-9" loading={busy} onClick={() => applyRange(from, to)}><CalendarDays /> Apply</Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="secondary" onClick={() => quick(1)}>Today</Button>
            <Button size="sm" variant="secondary" onClick={() => quick(7)}>7 days</Button>
            <Button size="sm" variant="secondary" onClick={() => quick(30)}>30 days</Button>
          </div>
        </CardContent>
      </Card>

      <section aria-label="Inventory metrics" className="mb-6">
        <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-[0.14em] text-neutral-500">Inventory</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <StatCard label="Active products" value={m.activeProducts} icon={Package} href="/products" />
          <StatCard label="Product variants" value={m.totalVariants} icon={Layers} href="/variants" />
          <StatCard label="Total SKUs" value={m.totalSkus} icon={Boxes} href="/inventory" />
          <StatCard label="Physical stock" value={m.physicalStock.toLocaleString('en-IN')} hint="Units on hand" icon={Warehouse} href="/inventory" />
          <StatCard label="Available stock" value={m.availableStock.toLocaleString('en-IN')} hint="On hand minus reserved" icon={PackageCheck} href="/inventory" tone="success" />
          <StatCard label="Reserved stock" value={m.reservedStock.toLocaleString('en-IN')} hint="Held for open orders" icon={Package} href="/orders" />
        </div>
      </section>

      <section aria-label="Operations metrics" className="mb-6">
        <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-[0.14em] text-neutral-500">Operations</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
          <StatCard label="Today's orders" value={m.todayOrders} icon={ShoppingCart} href="/orders" />
          <StatCard label="Pending picking" value={m.pendingPicking} icon={ClipboardCheck} href="/picking" tone={m.pendingPicking ? 'warning' : 'default'} />
          <StatCard label="Pending packing" value={m.pendingPacking} icon={PackageCheck} href="/picking" tone={m.pendingPacking ? 'warning' : 'default'} />
          <StatCard label="Orders shipped" value={m.shippedInRange} hint="In selected range" icon={Truck} href="/orders?status=SHIPPED" />
          <StatCard label="Low stock SKUs" value={m.lowStockSkus} icon={AlertTriangle} href="/inventory?filter=low" tone={m.lowStockSkus ? 'warning' : 'default'} />
          <StatCard label="Out-of-stock SKUs" value={m.outOfStockSkus} icon={PackageX} href="/inventory?filter=out" tone={m.outOfStockSkus ? 'danger' : 'default'} />
          <StatCard label="Returns pending inspection" value={m.pendingInspection} icon={RotateCcw} href="/returns?status=RECEIVED" tone={m.pendingInspection ? 'warning' : 'default'} />
        </div>
      </section>

      <div id="alerts" className="scroll-mt-24">
      <Card className="mb-5">
        <CardHeader>
          <CardTitle>Follow-ups due today</CardTitle>
          <CardDescription>Open customer follow-ups that are due today or overdue.</CardDescription>
        </CardHeader>
        <CardContent>
          {data.followUpsDueToday.length === 0 ? <EmptyState title="No follow-ups due today" /> : (
            <div className="overflow-x-auto rounded-xl border border-neutral-200">
              <table className="data-table w-full">
                <thead><tr><th>Task</th><th>Customer</th><th>Phone</th><th>Due</th><th className="text-right">Action</th></tr></thead>
                <tbody>
                  {data.followUpsDueToday.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <p className="text-sm font-semibold text-ink">{row.title}</p>
                        {row.notes ? <p className="text-xs text-neutral-500">{row.notes}</p> : null}
                      </td>
                      <td><Link href={`/customers/${row.customerId}`} className="text-sm font-semibold hover:underline">{row.customerName}</Link></td>
                      <td className="text-sm">{row.customerPhone}</td>
                      <td className="text-sm">{formatDate(row.dueDate)} {row.overdue ? <Badge variant="danger">Overdue</Badge> : <Badge variant="warning">Today</Badge>}</td>
                      <td className="text-right"><Button size="sm" variant="secondary" onClick={() => completeFollowUp(row.id)}><Check /> Done</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="mb-5">
        <CardHeader>
          <CardTitle>Low stock and reorder suggestions</CardTitle>
          <CardDescription>SKUs at or below their reorder level, with suggested reorder quantity.</CardDescription>
        </CardHeader>
        <CardContent>
          {data.lowStockItems.length === 0 ? <EmptyState title="No low-stock SKUs" /> : (
            <div className="overflow-x-auto rounded-xl border border-neutral-200">
              <table className="data-table w-full table-fixed">
                <thead><tr><th className="w-[18%]">SKU</th><th className="w-[16%]">Product</th><th className="w-[16%]">Variant</th><th className="w-[10%] text-right">On hand</th><th className="w-[10%] text-right">Reserved</th><th className="w-[10%] text-right">Available</th><th className="w-[10%] text-right">Reorder</th><th className="w-[10%] text-right">Suggest</th></tr></thead>
                <tbody>
                  {data.lowStockItems.map((row) => (
                    <tr key={row.variantId}>
                      <td className="truncate font-mono text-xs font-bold"><Link href={`/variants/${row.variantId}`} className="hover:underline">{row.sku}</Link></td>
                      <td className="truncate text-sm"><Link href={`/products/${row.productId}`} className="hover:underline">{row.productName}</Link></td>
                      <td className="truncate text-sm">{row.colour} / {row.size}</td>
                      <td className="text-right tabular-nums">{row.onHand}</td>
                      <td className="text-right tabular-nums">{row.reserved}</td>
                      <td className="text-right tabular-nums font-semibold">{row.available}</td>
                      <td className="text-right tabular-nums">{row.reorderLevel}</td>
                      <td className="text-right tabular-nums font-semibold">{row.suggestedReorder}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="mb-5">
        <CardHeader>
          <CardTitle>Stuck orders</CardTitle>
          <CardDescription>Orders waiting in picking, packing or dispatch longer than expected.</CardDescription>
        </CardHeader>
        <CardContent>
          {data.stuckOrders.length === 0 ? <EmptyState title="No stuck orders" /> : (
            <div className="overflow-x-auto rounded-xl border border-neutral-200">
              <table className="data-table w-full">
                <thead><tr><th>Order</th><th>Status</th><th>Customer</th><th className="text-right">Days</th><th className="text-right">Total</th></tr></thead>
                <tbody>
                  {data.stuckOrders.map((row) => (
                    <tr key={row.id}>
                      <td><Link href={`/orders?id=${row.id}`} className="font-mono text-xs font-bold hover:underline">{row.orderNumber}</Link></td>
                      <td className="text-sm">{row.status}</td>
                      <td className="text-sm">{row.customerName}</td>
                      <td className="text-right tabular-nums font-semibold">{row.ageDays}</td>
                      <td className="text-right tabular-nums">{formatCurrency(row.totalAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      </div>

      {includeFinancial ? (
        <section aria-label="Finance metrics" className="mb-6">
          <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-[0.14em] text-neutral-500">Finance</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-5">
            <StatCard label="Outstanding invoices" value={formatCurrency(data.metrics.outstandingInvoices)} icon={Layers} href="/invoices" tone="warning" />
            <StatCard label="Overdue invoices" value={formatCurrency(data.metrics.overdueInvoices)} icon={AlertTriangle} href="/invoices?state=OVERDUE" tone="danger" />
            <StatCard label="Paid this month" value={formatCurrency(data.metrics.paidThisMonthInvoices)} icon={PackageCheck} href="/invoices" tone="success" />
            <StatCard label="Draft invoices" value={data.metrics.draftInvoices} icon={Layers} href="/invoices?state=DRAFT" />
            <StatCard label="Expenses in range" value={formatCurrency(data.metrics.totalExpenses)} icon={Layers} href="/accounts" />
          </div>
        </section>
      ) : null}
      <DashboardCharts charts={data.charts} range={data.range} />
    </div>
  );
}
