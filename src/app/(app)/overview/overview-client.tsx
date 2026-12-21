'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity, AlertTriangle, CalendarCheck, ClipboardCheck, Clock, DollarSign, HeartPulse,
  Layers, Package, PackageCheck, PackageX, RotateCcw, ShoppingCart, Truck, Warehouse,
} from 'lucide-react';
import type { DashboardData } from '@/lib/dashboard';
import { formatCurrency } from '@/lib/utils';

const surface = 'rounded-xl border border-white/10 bg-[#111111] p-3 shadow-[0_4px_16px_rgba(0,0,0,0.3)]';
const accent = '#CEDE62';

function StatCard({ label, value, hint, icon: Icon, href, tone = 'default' }: {
  label: string; value: string | number; hint?: string;
  icon: React.ComponentType<{ className?: string }>; href?: string;
  tone?: 'default' | 'warning' | 'danger' | 'success';
}) {
  const toneColor = tone === 'warning' ? '#f59e0b' : tone === 'danger' ? '#ef4444' : tone === 'success' ? accent : '#9E9F9F';
  const inner = (
    <>
      <div className="flex items-start justify-between gap-1.5">
        <p className="text-[9px] font-semibold uppercase tracking-wider text-[#9E9F9F] leading-tight">{label}</p>
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/5" style={{ color: toneColor }}><Icon className="h-3.5 w-3.5" /></span>
      </div>
      <p className="mt-0.5 text-[18px] font-bold leading-tight tracking-tight text-[#F4F4F4]">{value}</p>
      {hint ? <p className="mt-0 text-[10px] text-[#9E9F9F] leading-tight">{hint}</p> : null}
    </>
  );
  const className = `${surface} transition-all hover:-translate-y-0.5 hover:border-white/20`;
  return href ? <Link href={href} className={className}>{inner}</Link> : <div className={className}>{inner}</div>;
}

function ListCard({ title, linkHref, linkLabel, empty, children }: { title: string; linkHref: string; linkLabel: string; empty: string; children: React.ReactNode }) {
  const hasChildren = React.Children.count(children) > 0;
  return (
    <div className={surface}>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[11px] font-semibold text-[#F4F4F4]">{title}</h3>
        <Link href={linkHref} className="text-[10px] font-semibold" style={{ color: accent }}>{linkLabel}</Link>
      </div>
      {hasChildren ? <ul className="space-y-1.5">{children}</ul> : <p className="py-4 text-center text-xs text-[#9E9F9F]">{empty}</p>}
    </div>
  );
}

export function OverviewClient({ user, data, announcement }: { user: { name: string; roleName: string }; data: DashboardData; announcement?: string }) {
  const router = useRouter();
  const [from, setFrom] = React.useState(data.range.from);
  const [to, setTo] = React.useState(data.range.to);
  const [busy, setBusy] = React.useState(false);
  const m = data.metrics;

  function applyRange(f: string, t: string) {
    setBusy(true);
    router.push(`/overview?from=${encodeURIComponent(f)}&to=${encodeURIComponent(t)}`);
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
    <div className="min-h-[calc(100vh-4rem)] rounded-2xl bg-[#040404] p-3 text-[#F4F4F4] sm:p-4">
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[9px] font-semibold uppercase tracking-[0.22em]" style={{ color: accent }}>Haulix-inspired overview</p>
          <h1 className="mt-0.5 text-lg font-bold tracking-tight text-[#F4F4F4]">Operations command center</h1>
          <p className="mt-0.5 text-xs text-[#9E9F9F]">Hello {user.name.split(' ')[0]} · {user.roleName} · live warehouse position.</p>
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#111111] px-2.5 py-1.5">
          <Activity className="h-3.5 w-3.5" style={{ color: accent }} />
          <span className="text-[11px] font-semibold text-[#F4F4F4]">Real-time metrics</span>
        </div>
      </div>

      {announcement ? <div className="mb-3 rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-xs text-[#F4F4F4]">{announcement}</div> : null}

      <div className={`${surface} mb-3`}>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="ov-from" className="mb-0.5 block text-[9px] font-semibold uppercase tracking-wider text-[#9E9F9F]">From</label>
              <input id="ov-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-8 w-[130px] rounded-md border border-white/10 bg-[#0a0a0a] px-2 text-xs text-[#F4F4F4]" />
            </div>
            <div>
              <label htmlFor="ov-to" className="mb-0.5 block text-[9px] font-semibold uppercase tracking-wider text-[#9E9F9F]">To</label>
              <input id="ov-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-8 w-[130px] rounded-md border border-white/10 bg-[#0a0a0a] px-2 text-xs text-[#F4F4F4]" />
            </div>
            <button type="button" className="h-8 rounded-md px-2.5 text-xs font-semibold text-[#040404]" style={{ backgroundColor: accent }} onClick={() => applyRange(from, to)} disabled={busy}>{busy ? '…' : 'Apply'}</button>
          </div>
          <div className="flex flex-wrap gap-1">
            {[1, 7, 30].map((d) => (
              <button key={d} type="button" onClick={() => quick(d)} className="h-8 rounded-md border border-white/10 bg-white/5 px-2.5 text-[11px] font-semibold text-[#F4F4F4] hover:bg-white/10">{d === 1 ? 'Today' : `${d}d`}</button>
            ))}
          </div>
        </div>
      </div>

      <section className="mb-3">
        <h2 className="mb-1.5 text-[9px] font-semibold uppercase tracking-[0.18em] text-[#9E9F9F]">Inventory</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
          <StatCard label="Active products" value={m.activeProducts} icon={Package} href="/products" />
          <StatCard label="Variants" value={m.totalVariants} icon={Layers} href="/variants" />
          <StatCard label="Physical stock" value={m.physicalStock.toLocaleString('en-IN')} hint="Units on hand" icon={Warehouse} href="/inventory" />
          <StatCard label="Available stock" value={m.availableStock.toLocaleString('en-IN')} hint="On hand minus reserved" icon={PackageCheck} href="/inventory" tone="success" />
          <StatCard label="Reserved stock" value={m.reservedStock.toLocaleString('en-IN')} hint="Held for orders" icon={Package} href="/orders" />
          <StatCard label="Healthy SKUs" value={m.healthyStockSkus} hint="Above reorder level" icon={HeartPulse} href="/inventory" tone="success" />
          <StatCard label="Low stock SKUs" value={m.lowStockSkus} icon={AlertTriangle} href="/inventory?filter=low" tone={m.lowStockSkus ? 'warning' : 'default'} />
          <StatCard label="Out-of-stock SKUs" value={m.outOfStockSkus} icon={PackageX} href="/inventory?filter=out" tone={m.outOfStockSkus ? 'danger' : 'default'} />
          <StatCard label="Damaged stock" value={m.damagedStock.toLocaleString('en-IN')} hint="Units damaged" icon={PackageX} href="/inventory" tone={m.damagedStock ? 'danger' : 'default'} />
        </div>
      </section>

      <section className="mb-3">
        <h2 className="mb-1.5 text-[9px] font-semibold uppercase tracking-[0.18em] text-[#9E9F9F]">Operations</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
          <StatCard label="Today's orders" value={m.todayOrders} icon={ShoppingCart} href="/orders" />
          <StatCard label="Pending picking" value={m.pendingPicking} icon={ClipboardCheck} href="/picking" tone={m.pendingPicking ? 'warning' : 'default'} />
          <StatCard label="Pending packing" value={m.pendingPacking} icon={PackageCheck} href="/picking" tone={m.pendingPacking ? 'warning' : 'default'} />
          <StatCard label="Orders shipped" value={m.shippedInRange} hint="In selected range" icon={Truck} href="/orders?status=SHIPPED" />
          <StatCard label="Orders in range" value={m.rangeOrderCount} hint="Non-cancelled" icon={ShoppingCart} href="/orders" />
          <StatCard label="Range value" value={formatCurrency(m.rangeOrderValue)} hint="Non-cancelled" icon={DollarSign} href="/orders" />
          <StatCard label="Stuck orders" value={m.stuckOrdersTotal} icon={Clock} href="/orders" tone={m.stuckOrdersTotal ? 'warning' : 'default'} />
        </div>
      </section>

      <section className="mb-3">
        <h2 className="mb-1.5 text-[9px] font-semibold uppercase tracking-[0.18em] text-[#9E9F9F]">Returns & follow-ups</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
          <StatCard label="Returns pending inspection" value={m.pendingInspection} icon={RotateCcw} href="/returns?status=RECEIVED" tone={m.pendingInspection ? 'warning' : 'default'} />
          <StatCard label="Open returns" value={m.openReturns} icon={RotateCcw} href="/returns" tone={m.openReturns ? 'warning' : 'default'} />
          <StatCard label="Follow-ups due" value={m.followUpsDueToday} icon={CalendarCheck} href="/customers" tone={m.followUpsDueToday ? 'warning' : 'default'} />
        </div>
      </section>

      <div className="grid gap-2 lg:grid-cols-3">
        <ListCard title="Low stock and reorder" linkHref="/inventory?filter=low" linkLabel="Open inventory" empty="No low-stock SKUs.">
          {data.lowStockItems.slice(0, 6).map((row) => (
            <li key={row.variantId} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-2 py-1.5 text-xs">
              <div className="min-w-0">
                <p className="truncate font-mono text-[10px] font-bold text-[#F4F4F4]">{row.sku}</p>
                <p className="truncate text-[10px] text-[#9E9F9F]">{row.productName} · {row.colour}/{row.size}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-[11px] font-semibold" style={{ color: accent }}>{row.available} avail</p>
                <p className="text-[9px] text-[#9E9F9F]">reorder {row.reorderLevel}</p>
              </div>
            </li>
          ))}
        </ListCard>

        <ListCard title="Stuck orders" linkHref="/orders" linkLabel="Open orders" empty="No stuck orders.">
          {data.stuckOrders.slice(0, 6).map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-2 py-1.5 text-xs">
              <div className="min-w-0">
                <p className="truncate font-mono text-[10px] font-bold text-[#F4F4F4]">{row.orderNumber}</p>
                <p className="truncate text-[10px] text-[#9E9F9F]">{row.status} · {row.customerName}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-[11px] font-semibold text-[#f59e0b]">{row.ageDays} days</p>
                <p className="text-[9px] text-[#9E9F9F]">{formatCurrency(row.totalAmount)}</p>
              </div>
            </li>
          ))}
        </ListCard>

        <ListCard title="Follow-ups due" linkHref="/customers" linkLabel="Open customers" empty="No follow-ups due.">
          {data.followUpsDueToday.slice(0, 6).map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-2 py-1.5 text-xs">
              <div className="min-w-0">
                <p className="truncate text-[10px] font-bold text-[#F4F4F4]">{row.title}</p>
                <p className="truncate text-[10px] text-[#9E9F9F]">{row.customerName} · {row.customerPhone}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-[10px] font-semibold" style={{ color: accent }}>{row.overdue ? 'Overdue' : 'Today'}</p>
              </div>
            </li>
          ))}
        </ListCard>
      </div>

      <div className="mt-3 grid gap-2 lg:grid-cols-2">
        <ListCard title="Fast moving products" linkHref="/reports" linkLabel="Reports" empty="No sales in range.">
          {data.charts.fastMoving.slice(0, 5).map((row) => (
            <li key={row.productId} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-2 py-1.5 text-xs">
              <p className="truncate text-[10px] font-bold text-[#F4F4F4]">{row.name}</p>
              <p className="shrink-0 text-[10px] font-semibold" style={{ color: accent }}>{row.unitsSold} units</p>
            </li>
          ))}
        </ListCard>
        <ListCard title="Slow moving products" linkHref="/reports" linkLabel="Reports" empty="No products.">
          {data.charts.slowMoving.slice(0, 5).map((row) => (
            <li key={row.productId} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-2 py-1.5 text-xs">
              <p className="truncate text-[10px] font-bold text-[#F4F4F4]">{row.name}</p>
              <p className="shrink-0 text-[10px] font-semibold text-[#9E9F9F]">{row.unitsSold} units</p>
            </li>
          ))}
        </ListCard>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        <Link href="/dashboard" className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-[#F4F4F4] hover:bg-white/10">Open detailed dashboard</Link>
        <Link href="/inventory" className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-[#F4F4F4] hover:bg-white/10">Open inventory</Link>
        <Link href="/orders" className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-[#F4F4F4] hover:bg-white/10">Open orders</Link>
      </div>
    </div>
  );
}
