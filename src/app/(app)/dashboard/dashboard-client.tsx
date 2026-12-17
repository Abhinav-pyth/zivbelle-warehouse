'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  AlertTriangle, Boxes, CalendarDays, ClipboardCheck, IndianRupee, Layers, Package, PackageCheck, PackageX,
  RotateCcw, ShoppingCart, Truck, Warehouse,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { Alert, EmptyState, PageHeader } from '@/components/ui/feedback';
import type { DashboardData } from '@/lib/dashboard';
import { formatCurrency } from '@/lib/utils';

const CHART_COLORS = ['#0a0a0a', '#525252', '#8a8a8a', '#b8b8b8', '#3f3f46', '#a1a1aa', '#d4d4d8'];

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

function shortDate(value: string) {
  const d = new Date(`${value}T00:00:00.000Z`);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
}

export function DashboardClient({ user, data, denied, announcement }: { user: { name: string; roleName: string }; data: DashboardData; denied?: boolean; announcement?: string }) {
  const router = useRouter();
  const [from, setFrom] = React.useState(data.range.from);
  const [to, setTo] = React.useState(data.range.to);
  const [busy, setBusy] = React.useState(false);
  const m = data.metrics;

  function applyRange(f: string, t: string) {
    setBusy(true);
    router.push(`/dashboard?from=${encodeURIComponent(f)}&to=${encodeURIComponent(t)}`);
  }
  React.useEffect(() => { setBusy(false); }, [data.range.from, data.range.to]);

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
                      <td className="truncate font-mono text-xs font-bold">{row.sku}</td>
                      <td className="truncate text-sm">{row.productName}</td>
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

      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Orders by day</CardTitle>
            <CardDescription>Order count and order value for {shortDate(data.range.from)} – {shortDate(data.range.to)} (cancelled orders excluded).</CardDescription>
          </CardHeader>
          <CardContent>
            {data.charts.ordersByDay.length === 0 ? <EmptyState title="No days in range" /> : (
              <div className="h-[280px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.charts.ordersByDay} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <defs>
                      <linearGradient id="ordersFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#0a0a0a" stopOpacity={0.22} />
                        <stop offset="100%" stopColor="#0a0a0a" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e5" vertical={false} />
                    <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 11, fill: '#737373' }} tickLine={false} axisLine={false} minTickGap={24} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#737373' }} tickLine={false} axisLine={false} />
                    <Tooltip formatter={(value: unknown, name: unknown) => [name === 'value' ? formatCurrency(Number(value ?? 0)) : Number(value ?? 0), name === 'value' ? 'Order value' : 'Orders']} labelFormatter={(l) => shortDate(String(l))} contentStyle={{ borderRadius: 10, borderColor: '#e5e5e5', fontSize: 12 }} />
                    <Area type="monotone" dataKey="orders" name="orders" stroke="#0a0a0a" strokeWidth={2} fill="url(#ordersFill)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Sales by category</CardTitle>
            <CardDescription>Revenue from non-cancelled orders in range.</CardDescription>
          </CardHeader>
          <CardContent>
            {data.charts.salesByCategory.length === 0 ? <EmptyState icon={IndianRupee} title="No sales in this range" description="Orders created in the selected dates will appear here." /> : (
              <>
                <div className="h-[230px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={data.charts.salesByCategory} dataKey="revenue" nameKey="category" innerRadius={56} outerRadius={86} paddingAngle={2} stroke="#fff" strokeWidth={1}>
                        {data.charts.salesByCategory.map((entry, i) => <Cell key={entry.category} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                      </Pie>
                      <Tooltip formatter={(value: unknown, name: unknown) => [formatCurrency(Number(value ?? 0)), String(name)]} contentStyle={{ borderRadius: 10, borderColor: '#e5e5e5', fontSize: 12 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <ul className="mt-2 space-y-1.5">
                  {data.charts.salesByCategory.map((c, i) => (
                    <li key={c.category} className="flex items-center justify-between gap-2 text-sm">
                      <span className="flex items-center gap-2 text-neutral-600"><span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }} />{c.category} <span className="text-xs text-neutral-400">({c.units} units)</span></span>
                      <span className="font-semibold text-ink">{formatCurrency(c.revenue)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Inventory by category</CardTitle>
            <CardDescription>On-hand and available units for each footwear category.</CardDescription>
          </CardHeader>
          <CardContent>
            {data.charts.inventoryByCategory.length === 0 ? <EmptyState title="No inventory yet" /> : (
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.charts.inventoryByCategory} margin={{ top: 8, right: 8, left: -18, bottom: 0 }} barGap={4}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e5" vertical={false} />
                    <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#737373' }} tickLine={false} axisLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#737373' }} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={{ borderRadius: 10, borderColor: '#e5e5e5', fontSize: 12 }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="onHand" name="On hand" fill="#0a0a0a" radius={[4, 4, 0, 0]} maxBarSize={38} />
                    <Bar dataKey="available" name="Available" fill="#a3a3a3" radius={[4, 4, 0, 0]} maxBarSize={38} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="grid gap-5">
          <MovingList title="Fast-moving products" description="Highest units sold in range." items={data.charts.fastMoving} empty="No sales in this range." />
          <MovingList title="Slow-moving products" description="Lowest units sold in range." items={data.charts.slowMoving} empty="No products yet." />
        </div>
      </div>
    </div>
  );
}

function MovingList({ title, description, items, empty }: { title: string; description: string; items: { productId: string; name: string; unitsSold: number }[]; empty: string }) {
  const max = Math.max(1, ...items.map((i) => i.unitsSold));
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">{title}</CardTitle>
        <CardDescription className="text-xs">{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? <p className="py-3 text-sm text-neutral-500">{empty}</p> : (
          <ul className="space-y-3">
            {items.map((p, i) => (
              <li key={p.productId}>
                <div className="mb-1 flex items-center justify-between gap-3 text-sm">
                  <span className="truncate"><span className="mr-1.5 text-xs font-semibold text-neutral-400">{i + 1}.</span>{p.name}</span>
                  <span className="shrink-0 font-semibold tabular-nums">{p.unitsSold} <span className="text-xs font-normal text-neutral-500">units</span></span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-100"><div className="h-full rounded-full bg-ink" style={{ width: `${Math.max(2, (p.unitsSold / max) * 100)}%` }} /></div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
