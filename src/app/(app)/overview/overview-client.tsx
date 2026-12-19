'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle, Boxes, ClipboardCheck, Layers, Package, PackageCheck, PackageX,
  RotateCcw, ShoppingCart, Truck, Warehouse, Activity,
} from 'lucide-react';
import type { DashboardData } from '@/lib/dashboard';
import { formatCurrency } from '@/lib/utils';

const surface = 'rounded-2xl border border-white/10 bg-[#111111] p-4 shadow-[0_8px_30px_rgba(0,0,0,0.35)]';
const accent = '#CEDE62';

function StatCard({ label, value, hint, icon: Icon, href, tone = 'default' }: {
  label: string; value: string | number; hint?: string;
  icon: React.ComponentType<{ className?: string }>; href?: string;
  tone?: 'default' | 'warning' | 'danger' | 'success';
}) {
  const toneColor = tone === 'warning' ? '#f59e0b' : tone === 'danger' ? '#ef4444' : tone === 'success' ? accent : '#9E9F9F';
  const inner = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9E9F9F]">{label}</p>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/5" style={{ color: toneColor }}><Icon className="h-4 w-4" /></span>
      </div>
      <p className="mt-1 text-[26px] font-bold leading-tight tracking-tight text-[#F4F4F4]">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-[#9E9F9F]">{hint}</p> : null}
    </>
  );
  const className = `${surface} transition-all hover:-translate-y-0.5 hover:border-white/20`;
  return href ? <Link href={href} className={className}>{inner}</Link> : <div className={className}>{inner}</div>;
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
    <div className="min-h-[calc(100vh-4rem)] rounded-3xl bg-[#040404] p-4 text-[#F4F4F4] sm:p-6">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em]" style={{ color: accent }}>Haulix-inspired overview</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#F4F4F4]">Operations command center</h1>
          <p className="mt-1 text-sm text-[#9E9F9F]">Hello {user.name.split(' ')[0]} · {user.roleName} workspace · live warehouse position and workload.</p>
        </div>
        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#111111] px-3 py-2">
          <Activity className="h-4 w-4" style={{ color: accent }} />
          <span className="text-xs font-semibold text-[#F4F4F4]">Real-time metrics</span>
        </div>
      </div>

      {announcement ? <div className="mb-5 rounded-xl border border-white/10 bg-[#111111] px-4 py-3 text-sm text-[#F4F4F4]">{announcement}</div> : null}

      <div className={`${surface} mb-5`}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-wrap items-end gap-2.5">
            <div>
              <label htmlFor="ov-from" className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#9E9F9F]">From</label>
              <input id="ov-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-[150px] rounded-lg border border-white/10 bg-[#0a0a0a] px-3 text-sm text-[#F4F4F4]" />
            </div>
            <div>
              <label htmlFor="ov-to" className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[#9E9F9F]">To</label>
              <input id="ov-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-[150px] rounded-lg border border-white/10 bg-[#0a0a0a] px-3 text-sm text-[#F4F4F4]" />
            </div>
            <button type="button" className="h-9 rounded-lg px-3 text-sm font-semibold text-[#040404]" style={{ backgroundColor: accent }} onClick={() => applyRange(from, to)} disabled={busy}>{busy ? 'Applying…' : 'Apply'}</button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[1, 7, 30].map((d) => (
              <button key={d} type="button" onClick={() => quick(d)} className="h-9 rounded-lg border border-white/10 bg-white/5 px-3 text-xs font-semibold text-[#F4F4F4] hover:bg-white/10">{d === 1 ? 'Today' : `${d} days`}</button>
            ))}
          </div>
        </div>
      </div>

      <section className="mb-6">
        <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-[0.18em] text-[#9E9F9F]">Inventory</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <StatCard label="Active products" value={m.activeProducts} icon={Package} href="/products" />
          <StatCard label="Variants" value={m.totalVariants} icon={Layers} href="/variants" />
          <StatCard label="Total SKUs" value={m.totalSkus} icon={Boxes} href="/inventory" />
          <StatCard label="Physical stock" value={m.physicalStock.toLocaleString('en-IN')} hint="Units on hand" icon={Warehouse} href="/inventory" />
          <StatCard label="Available stock" value={m.availableStock.toLocaleString('en-IN')} hint="On hand minus reserved" icon={PackageCheck} href="/inventory" tone="success" />
          <StatCard label="Reserved stock" value={m.reservedStock.toLocaleString('en-IN')} hint="Held for open orders" icon={Package} href="/orders" />
        </div>
      </section>

      <section className="mb-6">
        <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-[0.18em] text-[#9E9F9F]">Operations</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
          <StatCard label="Today's orders" value={m.todayOrders} icon={ShoppingCart} href="/orders" />
          <StatCard label="Pending picking" value={m.pendingPicking} icon={ClipboardCheck} href="/picking" tone={m.pendingPicking ? 'warning' : 'default'} />
          <StatCard label="Pending packing" value={m.pendingPacking} icon={PackageCheck} href="/picking" tone={m.pendingPacking ? 'warning' : 'default'} />
          <StatCard label="Orders shipped" value={m.shippedInRange} hint="In selected range" icon={Truck} href="/orders?status=SHIPPED" />
          <StatCard label="Low stock SKUs" value={m.lowStockSkus} icon={AlertTriangle} href="/inventory?filter=low" tone={m.lowStockSkus ? 'warning' : 'default'} />
          <StatCard label="Out-of-stock SKUs" value={m.outOfStockSkus} icon={PackageX} href="/inventory?filter=out" tone={m.outOfStockSkus ? 'danger' : 'default'} />
          <StatCard label="Returns pending" value={m.pendingInspection} icon={RotateCcw} href="/returns?status=RECEIVED" tone={m.pendingInspection ? 'warning' : 'default'} />
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className={surface}>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#F4F4F4]">Low stock and reorder</h3>
            <Link href="/inventory?filter=low" className="text-xs font-semibold" style={{ color: accent }}>Open inventory</Link>
          </div>
          {data.lowStockItems.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#9E9F9F]">No low-stock SKUs.</p>
          ) : (
            <ul className="space-y-2">
              {data.lowStockItems.slice(0, 6).map((row) => (
                <li key={row.variantId} className="flex items-center justify-between gap-3 rounded-xl bg-white/5 px-3 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-bold text-[#F4F4F4]">{row.sku}</p>
                    <p className="truncate text-xs text-[#9E9F9F]">{row.productName} · {row.colour} / {row.size}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold" style={{ color: accent }}>{row.available} avail</p>
                    <p className="text-xs text-[#9E9F9F]">reorder {row.reorderLevel}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className={surface}>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#F4F4F4]">Stuck orders</h3>
            <Link href="/orders" className="text-xs font-semibold" style={{ color: accent }}>Open orders</Link>
          </div>
          {data.stuckOrders.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#9E9F9F]">No stuck orders.</p>
          ) : (
            <ul className="space-y-2">
              {data.stuckOrders.slice(0, 6).map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-3 rounded-xl bg-white/5 px-3 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-bold text-[#F4F4F4]">{row.orderNumber}</p>
                    <p className="truncate text-xs text-[#9E9F9F]">{row.status} · {row.customerName}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold text-[#f59e0b]">{row.ageDays} days</p>
                    <p className="text-xs text-[#9E9F9F]">{formatCurrency(row.totalAmount)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        <Link href="/dashboard" className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-[#F4F4F4] hover:bg-white/10">Open detailed dashboard</Link>
        <Link href="/inventory" className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-[#F4F4F4] hover:bg-white/10">Open inventory</Link>
        <Link href="/orders" className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-[#F4F4F4] hover:bg-white/10">Open orders</Link>
      </div>
    </div>
  );
}