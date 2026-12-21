'use client';

import * as React from 'react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { IndianRupee } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import type { DashboardData } from '@/lib/dashboard';
import { formatCurrency } from '@/lib/utils';

const CHART_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)', 'var(--chart-7)'];

function shortDate(value: string) {
  const d = new Date(`${value}T00:00:00.000Z`);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
}

export function DashboardCharts({ charts, range }: { charts: DashboardData['charts']; range: DashboardData['range'] }) {
  return (
    <div className="grid gap-5 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle>Orders by day</CardTitle>
          <CardDescription>Order count and order value for {shortDate(range.from)} – {shortDate(range.to)} (cancelled orders excluded).</CardDescription>
        </CardHeader>
        <CardContent>
          {charts.ordersByDay.length === 0 ? <EmptyState title="No days in range" /> : (
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={charts.ordersByDay} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="ordersFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.22} />
                      <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-border)" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 11, fill: 'var(--chart-tick)' }} tickLine={false} axisLine={false} minTickGap={24} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--chart-tick)' }} tickLine={false} axisLine={false} />
                  <Tooltip formatter={(value: unknown, name: unknown) => [name === 'value' ? formatCurrency(Number(value ?? 0)) : Number(value ?? 0), name === 'value' ? 'Order value' : 'Orders']} labelFormatter={(l) => shortDate(String(l))} contentStyle={{ borderRadius: 10, borderColor: 'var(--chart-border)', fontSize: 12 }} />
                  <Area type="monotone" dataKey="orders" name="orders" stroke="var(--chart-1)" strokeWidth={2} fill="url(#ordersFill)" />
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
          {charts.salesByCategory.length === 0 ? <EmptyState icon={IndianRupee} title="No sales in this range" description="Orders created in the selected dates will appear here." /> : (
            <>
              <div className="h-[230px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={charts.salesByCategory} dataKey="revenue" nameKey="category" innerRadius={56} outerRadius={86} paddingAngle={2} stroke="#fff" strokeWidth={1}>
                      {charts.salesByCategory.map((entry, i) => <Cell key={entry.category} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                    </Pie>
                    <Tooltip formatter={(value: unknown, name: unknown) => [formatCurrency(Number(value ?? 0)), String(name)]} contentStyle={{ borderRadius: 10, borderColor: 'var(--chart-border)', fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="mt-2 space-y-1.5">
                {charts.salesByCategory.map((c, i) => (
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
          {charts.inventoryByCategory.length === 0 ? <EmptyState title="No inventory yet" /> : (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.inventoryByCategory} margin={{ top: 8, right: 8, left: -18, bottom: 0 }} barGap={4}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-border)" vertical={false} />
                  <XAxis dataKey="category" tick={{ fontSize: 11, fill: 'var(--chart-tick)' }} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--chart-tick)' }} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 10, borderColor: 'var(--chart-border)', fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="onHand" name="On hand" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={38} />
                  <Bar dataKey="available" name="Available" fill="var(--chart-alt)" radius={[4, 4, 0, 0]} maxBarSize={38} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-5">
        <MovingList title="Fast-moving products" description="Highest units sold in range." items={charts.fastMoving} empty="No sales in this range." />
        <MovingList title="Slow-moving products" description="Lowest units sold in range." items={charts.slowMoving} empty="No products yet." />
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
