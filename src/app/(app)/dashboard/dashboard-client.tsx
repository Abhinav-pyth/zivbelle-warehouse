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
import { Alert, EmptyState } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import type { DashboardData } from '@/lib/dashboard';
import { formatCurrency, formatDate } from '@/lib/utils';

const DashboardCharts = dynamic(() => import('./dashboard-charts').then((m) => m.DashboardCharts), {
  ssr: false,
  loading: () => <div className="h-64 animate-pulse rounded-2xl border border-neutral-200 bg-white" />,
});

const statTones = {
  default: { icon: 'from-neutral-100 to-neutral-50 text-neutral-600', glow: 'from-neutral-100/60' },
  warning: { icon: 'from-amber-100 to-amber-50 text-amber-600', glow: 'from-amber-100/60' },
  danger: { icon: 'from-red-100 to-red-50 text-red-600', glow: 'from-red-100/60' },
  success: { icon: 'from-emerald-100 to-emerald-50 text-emerald-600', glow: 'from-emerald-100/60' },
} as const;

function StatCard({ label, value, hint, icon: Icon, href, tone = 'default' }: { label: string; value: string | number; hint?: string; icon: React.ComponentType<{ className?: string }>; href?: string; tone?: 'default' | 'warning' | 'danger' | 'success' }) {
  const t = statTones[tone];
  const inner = (
    <div className="group relative overflow-hidden rounded-2xl border border-white/70 bg-white/80 p-4 shadow-[0_8px_30px_rgba(15,23,42,0.06)] backdrop-blur-md transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_16px_40px_rgba(15,23,42,0.12)]">
      <div className={`pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-gradient-to-br ${t.glow} to-transparent opacity-70 blur-xl transition-opacity group-hover:opacity-100`} />
      <div className="relative flex items-start justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{label}</p>
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${t.icon} shadow-inner`}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <p className="relative mt-2 text-2xl font-bold leading-tight tracking-tight text-ink">{value}</p>
      {hint ? <p className="relative mt-0.5 text-xs text-neutral-500">{hint}</p> : null}
    </div>
  );
  return href ? (
    <Link href={href} className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded-2xl">{inner}</Link>
  ) : (
    inner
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
    <div className="relative">
      <div data-tour="dashboard-header" className="relative mb-6 overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-indigo-900 to-violet-900 p-6 text-white shadow-[0_20px_60px_rgba(30,41,59,0.35)] sm:p-8">
        <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-indigo-400/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-10 h-56 w-56 rounded-full bg-violet-400/20 blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-sm font-medium text-indigo-200/90">Welcome back</p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">Good to see you, {user.name.split(' ')[0]}</h1>
            <p className="mt-2 max-w-xl text-sm text-indigo-100/80">Live warehouse position, today&apos;s workload and stock movement trends.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {user.role === 'ADMIN' ? <>
              <Link href="/reports"><Button size="sm" variant="secondary" className="bg-white/10 text-white hover:bg-white/20 border-white/20">Reports</Button></Link>
              <Link href="/inventory"><Button size="sm" variant="secondary" className="bg-white/10 text-white hover:bg-white/20 border-white/20">Inventory</Button></Link>
              <Link href="/orders"><Button size="sm" variant="secondary" className="bg-white/10 text-white hover:bg-white/20 border-white/20">Orders</Button></Link>
              <Link href="/settings"><Button size="sm" variant="secondary" className="bg-white/10 text-white hover:bg-white/20 border-white/20">Settings</Button></Link>
            </> : null}
            {user.role === 'WAREHOUSE_MANAGER' ? <>
              <Link href="/stock-in"><Button size="sm" variant="secondary" className="bg-white/10 text-white hover:bg-white/20 border-white/20">Receive stock</Button></Link>
              <Link href="/inventory"><Button size="sm" variant="secondary" className="bg-white/10 text-white hover:bg-white/20 border-white/20">Inventory</Button></Link>
              <Link href="/orders"><Button size="sm" variant="secondary" className="bg-white/10 text-white hover:bg-white/20 border-white/20">Pending orders</Button></Link>
              <Link href="/returns"><Button size="sm" variant="secondary" className="bg-white/10 text-white hover:bg-white/20 border-white/20">Returns</Button></Link>
              <Link href="/shipping"><Button size="sm" variant="secondary" className="bg-white/10 text-white hover:bg-white/20 border-white/20">Dispatch</Button></Link>
            </> : null}
            {user.role === 'WAREHOUSE_STAFF' ? <>
              <Link href="/scanner"><Button size="sm" variant="secondary" className="bg-white/10 text-white hover:bg-white/20 border-white/20">Scan barcode</Button></Link>
              <Link href="/stock-in"><Button size="sm" variant="secondary" className="bg-white/10 text-white hover:bg-white/20 border-white/20">Receive stock</Button></Link>
              <Link href="/picking"><Button size="sm" variant="secondary" className="bg-white/10 text-white hover:bg-white/20 border-white/20">Picking & packing</Button></Link>
              <Link href="/inventory"><Button size="sm" variant="secondary" className="bg-white/10 text-white hover:bg-white/20 border-white/20">Inventory</Button></Link>
            </> : null}
            {user.role === 'ACCOUNTANT' ? <>
              <Link href="/invoices"><Button size="sm" variant="secondary" className="bg-white/10 text-white hover:bg-white/20 border-white/20">Sales invoices</Button></Link>
              <Link href="/gst-invoices"><Button size="sm" variant="secondary" className="bg-white/10 text-white hover:bg-white/20 border-white/20">GST documents</Button></Link>
              <Link href="/accounts"><Button size="sm" variant="secondary" className="bg-white/10 text-white hover:bg-white/20 border-white/20">Accounts</Button></Link>
              <Link href="/reports"><Button size="sm" variant="secondary" className="bg-white/10 text-white hover:bg-white/20 border-white/20">Reports</Button></Link>
            </> : null}
          </div>
        </div>
      </div>

      {denied ? <Alert variant="warning" className="mb-5" title="Access denied">Your role does not allow that page. You were returned to the dashboard.</Alert> : null}
      {announcement ? <Alert variant="info" className="mb-5" title="Notice">{announcement}</Alert> : null}

      {data.lowStockItems.length + data.stuckOrders.length + data.followUpsDueToday.length > 0 ? (
        <div className="mb-5 overflow-hidden rounded-2xl border border-amber-200/60 bg-gradient-to-r from-amber-50 to-orange-50 p-4 shadow-sm">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-amber-900">
            <span className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4" /> Needs attention</span>
            {data.metrics.followUpsDueToday > 0 ? <span><strong>{data.metrics.followUpsDueToday}</strong> customer follow-up(s) are due today or overdue.</span> : null}
            {data.lowStockItems.length > 0 ? <span><strong>{data.lowStockItems.length}</strong> low-stock SKU(s) need a reorder.</span> : null}
            {data.stuckOrders.length > 0 ? <span><strong>{data.stuckOrders.length}</strong> order(s) are stuck and need action.</span> : null}
            <a href="#alerts" className="font-semibold underline underline-offset-2">Open alerts</a>
          </div>
        </div>
      ) : null}

      <div className="mb-5 rounded-2xl border border-neutral-200/70 bg-white/70 p-4 shadow-[0_8px_30px_rgba(15,23,42,0.05)] backdrop-blur-md">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-wrap items-end gap-2.5">
            <div>
              <label htmlFor="dash-from" className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-neutral-500">From</label>
              <Input id="dash-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-[150px] rounded-xl" />
            </div>
            <div>
              <label htmlFor="dash-to" className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-neutral-500">To</label>
              <Input id="dash-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-[150px] rounded-xl" />
            </div>
            <Button size="sm" className="h-9 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700" loading={busy} onClick={() => applyRange(from, to)}><CalendarDays /> Apply</Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="secondary" className="rounded-xl" onClick={() => quick(1)}>Today</Button>
            <Button size="sm" variant="secondary" className="rounded-xl" onClick={() => quick(7)}>7 days</Button>
            <Button size="sm" variant="secondary" className="rounded-xl" onClick={() => quick(30)}>30 days</Button>
          </div>
        </div>
      </div>

      <section aria-label="Inventory metrics" className="mb-6">
        <div className="mb-3 flex items-center gap-2">
          <span className="h-1 w-8 rounded-full bg-gradient-to-r from-indigo-500 to-violet-500" />
          <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-500">Inventory</h2>
        </div>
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
        <div className="mb-3 flex items-center gap-2">
          <span className="h-1 w-8 rounded-full bg-gradient-to-r from-indigo-500 to-violet-500" />
          <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-500">Operations</h2>
        </div>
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
        <Card className="mb-5 overflow-hidden rounded-2xl border-neutral-200/70 bg-white/80 shadow-[0_8px_30px_rgba(15,23,42,0.05)] backdrop-blur-md">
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

        <Card className="mb-5 overflow-hidden rounded-2xl border-neutral-200/70 bg-white/80 shadow-[0_8px_30px_rgba(15,23,42,0.05)] backdrop-blur-md">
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

        <Card className="mb-5 overflow-hidden rounded-2xl border-neutral-200/70 bg-white/80 shadow-[0_8px_30px_rgba(15,23,42,0.05)] backdrop-blur-md">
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
          <div className="mb-3 flex items-center gap-2">
            <span className="h-1 w-8 rounded-full bg-gradient-to-r from-indigo-500 to-violet-500" />
            <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-neutral-500">Finance</h2>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-5">
            <StatCard label="Outstanding invoices" value={formatCurrency(data.metrics.outstandingInvoices)} icon={Layers} href="/invoices" tone="warning" />
            <StatCard label="Overdue invoices" value={formatCurrency(data.metrics.overdueInvoices)} icon={AlertTriangle} href="/invoices?state=OVERDUE" tone="danger" />
            <StatCard label="Paid this month" value={formatCurrency(data.metrics.paidThisMonthInvoices)} icon={PackageCheck} href="/invoices" tone="success" />
            <StatCard label="Draft invoices" value={data.metrics.draftInvoices} icon={Layers} href="/invoices?state=DRAFT" />
            <StatCard label="Expenses in range" value={formatCurrency(data.metrics.totalExpenses)} icon={Layers} href="/accounts" />
          </div>
        </section>
      ) : null}
      <div className="overflow-hidden rounded-3xl border border-neutral-200/70 bg-white/80 shadow-[0_8px_30px_rgba(15,23,42,0.05)] backdrop-blur-md">
        <DashboardCharts charts={data.charts} range={data.range} />
      </div>
    </div>
  );
}