'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronDown, ChevronRight, ClipboardList, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/form';
import { EmptyState, PageHeader } from '@/components/ui/feedback';
import { FilterBar, SearchInput } from '@/components/ui/filters';
import { useToast } from '@/components/ui/toast';
import { apiFetch } from '@/lib/client';
import { formatCurrency } from '@/lib/utils';
import { ProductQuickView } from '@/components/product-quick-view';
import { useSortable } from '@/lib/use-sortable';

interface Recommendation {
  variantId: string;
  productId: string;
  sku: string;
  barcode: string;
  productName: string;
  designCode: string;
  categoryId: string;
  categoryName: string;
  colour: string;
  size: string;
  supplierId: string | null;
  supplierName: string | null;
  supplierActive: boolean;
  physicalStock: number;
  reservedStock: number;
  availableStock: number;
  incomingStock: number;
  onOrderStock: number;
  inventoryPosition: number;
  periodDays: number;
  grossUnitsSold: number;
  returnedUnits: number;
  netUnitsSold: number;
  averageDailyDemand: number;
  leadTimeDays: number;
  safetyStockDays: number;
  targetCoverageDays: number;
  minimumStock: number;
  moq: number;
  packSize: number;
  reorderPoint: number;
  targetStock: number;
  reorderDate: string | null;
  expectedDeliveryDate: string | null;
  recommendedQuantity: number;
  needsReorder: boolean;
  unitCost: number;
  estimatedTotal: number;
  priority: 'critical' | 'high' | 'medium' | 'low' | 'none';
  confidence: 'high' | 'low';
  lowConfidenceReason: string | null;
  reasons: string[];
}

interface PlanData {
  periodDays: number;
  generatedAt: string;
  items: Recommendation[];
}

interface Meta {
  categories: { id: string; name: string }[];
  manufacturers: { id: string; name: string }[];
  suppliers: { id: string; name: string; isActive: boolean }[];
  colours: { id: string; name: string }[];
  sizes: { id: string; label: string }[];
}

interface Filters {
  periodDays: number;
  supplierId: string;
  manufacturerId: string;
  categoryId: string;
  colourId: string;
  sizeId: string;
  search: string;
  includeDisabled: boolean;
}

const PRIORITY_VARIANT: Record<Recommendation['priority'], 'danger' | 'warning' | 'info' | 'neutral' | 'success'> = {
  critical: 'danger',
  high: 'warning',
  medium: 'info',
  low: 'neutral',
  none: 'success',
};

export function ReorderPlannerClient({ initial, meta, filters, canManage, canApprove: _canApprove }: {
  initial: PlanData;
  meta: Meta;
  filters: Filters;
  canManage: boolean;
  canApprove: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [period, setPeriod] = React.useState(String(filters.periodDays));
  const [supplierId, setSupplierId] = React.useState(filters.supplierId);
  const [manufacturerId, setManufacturerId] = React.useState(filters.manufacturerId);
  const [categoryId, setCategoryId] = React.useState(filters.categoryId);
  const [colourId, setColourId] = React.useState(filters.colourId);
  const [sizeId, setSizeId] = React.useState(filters.sizeId);
  const [search, setSearch] = React.useState(filters.search);
  const [includeDisabled, setIncludeDisabled] = React.useState(filters.includeDisabled);
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [creating, setCreating] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);

  const { toggle, sorted } = useSortable(initial.items, 'recommendedQuantity', 'desc');

  function navigate(next?: Partial<Filters>) {
    const params = new URLSearchParams();
    const f = { periodDays: Number(period), supplierId, manufacturerId, categoryId, colourId, sizeId, search, includeDisabled, ...next };
    if (f.periodDays !== 30) params.set('period', String(f.periodDays));
    if (f.supplierId) params.set('supplierId', f.supplierId);
    if (f.manufacturerId) params.set('manufacturerId', f.manufacturerId);
    if (f.categoryId) params.set('categoryId', f.categoryId);
    if (f.colourId) params.set('colourId', f.colourId);
    if (f.sizeId) params.set('sizeId', f.sizeId);
    if (f.search) params.set('search', f.search);
    if (f.includeDisabled) params.set('includeDisabled', '1');
    router.push(`/reorder-planner${params.toString() ? `?${params.toString()}` : ''}`);
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function toggleExpanded(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function createDraftOrders() {
    if (selected.size === 0) return;
    setCreating(true);
    try {
      const res = await apiFetch<{ purchaseOrders: { poNumber: string }[]; message: string }>('/api/reorder/purchase-orders', {
        method: 'POST',
        json: { periodDays: initial.periodDays, variantIds: [...selected] },
      });
      toast(res.message || 'Draft purchase orders created.', 'success');
      setSelected(new Set());
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not create draft purchase orders.', 'error');
    } finally {
      setCreating(false);
    }
  }

  async function refresh() {
    setRefreshing(true);
    try {
      await apiFetch('/api/reorder');
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not refresh reorder plan.', 'error');
    } finally {
      setRefreshing(false);
    }
  }

  const exportParams = new URLSearchParams();
  if (period !== '30') exportParams.set('period', period);
  if (supplierId) exportParams.set('supplierId', supplierId);
  if (manufacturerId) exportParams.set('manufacturerId', manufacturerId);
  if (categoryId) exportParams.set('categoryId', categoryId);
  if (colourId) exportParams.set('colourId', colourId);
  if (sizeId) exportParams.set('sizeId', sizeId);
  if (search) exportParams.set('search', search);
  if (includeDisabled) exportParams.set('includeDisabled', '1');
  const exportUrl = `/api/reorder/export${exportParams.toString() ? `?${exportParams.toString()}` : ''}`;

  const needsCount = initial.items.filter((i) => i.needsReorder).length;
  const estimatedTotal = initial.items.reduce((sum, i) => sum + i.estimatedTotal, 0);

  return (
    <div>
      <PageHeader
        title="Smart Reorder Planner"
        description="Demand-based replenishment recommendations. No stock or purchase orders are changed automatically."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={refresh} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh'}</Button>
            {canManage ? <Button type="button" size="sm" onClick={createDraftOrders} disabled={creating || selected.size === 0}>{creating ? 'Creating…' : `Create draft POs (${selected.size})`}</Button> : null}
            <Link href="/purchase-orders" className="inline-flex h-9 items-center gap-2 rounded-lg border border-neutral-300 px-3 text-sm font-semibold text-neutral-700 hover:bg-neutral-100">Purchase orders</Link>
            <a href={exportUrl} className="inline-flex h-9 items-center gap-2 rounded-lg border border-neutral-300 px-3 text-sm font-semibold text-neutral-700 hover:bg-neutral-100"><Download className="h-4 w-4" /> Export CSV</a>
          </div>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Card><CardContent className="pt-4"><p className="text-xs text-neutral-500">SKUs requiring purchase</p><p className="text-2xl font-bold text-ink">{needsCount}</p></CardContent></Card>
        <Card><CardContent className="pt-4"><p className="text-xs text-neutral-500">Recommended purchase value</p><p className="text-2xl font-bold text-ink">{formatCurrency(estimatedTotal)}</p></CardContent></Card>
        <Card><CardContent className="pt-4"><p className="text-xs text-neutral-500">Analysis period</p><p className="text-2xl font-bold text-ink">{initial.periodDays} days</p></CardContent></Card>
      </div>

      <FilterBar onSubmit={(e) => { e.preventDefault(); navigate(); }}>
        <SearchInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search SKU, product or design code" aria-label="Search reorder plan" />
        <Select value={period} onChange={(e) => setPeriod(e.target.value)} className="w-[110px]" aria-label="Demand period">
          <option value="30">30 days</option>
          <option value="60">60 days</option>
          <option value="90">90 days</option>
        </Select>
        <Select value={supplierId} onChange={(e) => { setSupplierId(e.target.value); navigate({ supplierId: e.target.value }); }} className="w-[160px]" aria-label="Filter by supplier">
          <option value="">All suppliers</option>
          {meta.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.isActive ? '' : ' (inactive)'}</option>)}
        </Select>
        <Select value={manufacturerId} onChange={(e) => { setManufacturerId(e.target.value); navigate({ manufacturerId: e.target.value }); }} className="w-[160px]" aria-label="Filter by manufacturer">
          <option value="">All manufacturers</option>
          {meta.manufacturers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </Select>
        <Select value={categoryId} onChange={(e) => { setCategoryId(e.target.value); navigate({ categoryId: e.target.value }); }} className="w-[150px]" aria-label="Filter by category">
          <option value="">All categories</option>
          {meta.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Select value={colourId} onChange={(e) => { setColourId(e.target.value); navigate({ colourId: e.target.value }); }} className="w-[130px]" aria-label="Filter by colour">
          <option value="">All colours</option>
          {meta.colours.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Select value={sizeId} onChange={(e) => { setSizeId(e.target.value); navigate({ sizeId: e.target.value }); }} className="w-[110px]" aria-label="Filter by size">
          <option value="">All sizes</option>
          {meta.sizes.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </Select>
        <label className="inline-flex items-center gap-2 text-sm text-neutral-700">
          <input type="checkbox" checked={includeDisabled} onChange={(e) => { setIncludeDisabled(e.target.checked); navigate({ includeDisabled: e.target.checked }); }} />
          Include disabled
        </label>
        <Button type="submit" variant="secondary">Apply</Button>
        {filters.search || filters.supplierId || filters.manufacturerId || filters.categoryId || filters.colourId || filters.sizeId || filters.includeDisabled ? (
          <Button type="button" variant="ghost" onClick={() => { setSearch(''); setSupplierId(''); setManufacturerId(''); setCategoryId(''); setColourId(''); setSizeId(''); setIncludeDisabled(false); router.push('/reorder-planner'); }}>Clear</Button>
        ) : null}
      </FilterBar>

      <div className="table-wrap">
        {initial.items.length === 0 ? (
          <EmptyState icon={ClipboardList} title="No reorder recommendations" description="No active variants match the selected filters." />
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: 32 }}></th>
                {canManage ? <th style={{ width: 32 }}><input type="checkbox" aria-label="Select all recommendations" checked={selected.size > 0 && selected.size === initial.items.filter((i) => i.needsReorder).length} onChange={(e) => { if (e.target.checked) setSelected(new Set(initial.items.filter((i) => i.needsReorder).map((i) => i.variantId))); else setSelected(new Set()); }} /></th> : null}
                <th onClick={() => toggle('productName')} className="cursor-pointer select-none">Product / SKU</th>
                <th>Supplier</th>
                <th className="text-right" onClick={() => toggle('availableStock')}>Available</th>
                <th className="text-right" onClick={() => toggle('incomingStock')}>Incoming</th>
                <th className="text-right" onClick={() => toggle('onOrderStock')}>On open POs</th>
                <th className="text-right" onClick={() => toggle('netUnitsSold')}>Net sold ({initial.periodDays}d)</th>
                <th className="text-right" onClick={() => toggle('reorderPoint')}>Reorder point</th>
                <th onClick={() => toggle('reorderDate')}>Order by</th>
                <th className="text-right" onClick={() => toggle('recommendedQuantity')}>Recommended</th>
                <th>Priority</th>
                <th>Confidence</th>
                <th className="text-right">Est. total</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((row) => {
                const isOpen = expanded.has(row.variantId);
                return (
                  <React.Fragment key={row.variantId}>
                    <tr>
                      <td>
                        <button type="button" onClick={() => toggleExpanded(row.variantId)} className="inline-flex h-6 w-6 items-center justify-center rounded hover:bg-neutral-200" aria-label={isOpen ? 'Collapse details' : 'Expand details'}>
                          {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </button>
                      </td>
                      {canManage ? <td><input type="checkbox" aria-label={`Select ${row.sku}`} checked={selected.has(row.variantId)} disabled={!row.needsReorder} onChange={() => toggleSelected(row.variantId)} /></td> : null}
                      <td>
                        <div className="min-w-[180px]">
                                                     <ProductQuickView variantId={row.variantId}><Link href={`/variants/${row.variantId}`} className="font-mono text-xs font-bold text-ink hover:underline">{row.sku}</Link></ProductQuickView>
                           <p className="mt-0.5 text-sm text-neutral-700"><ProductQuickView variantId={row.variantId}><Link href={`/products/${row.productId ?? ''}`} className="hover:underline">{row.productName}</Link></ProductQuickView></p>
                          <p className="text-xs text-neutral-500">{row.colour} / {row.size} · {row.categoryName}</p>
                        </div>
                      </td>
                      <td className="text-sm">
                        {row.supplierName ? (
                          <>
                            <span>{row.supplierName}</span>
                            {!row.supplierActive ? <Badge variant="danger" className="ml-1">Inactive</Badge> : null}
                          </>
                        ) : <span className="text-neutral-400">No preferred supplier</span>}
                      </td>
                      <td className="text-right tabular-nums font-semibold">{row.availableStock}</td>
                      <td className="text-right tabular-nums">{row.incomingStock}</td>
                      <td className="text-right tabular-nums">{row.onOrderStock}</td>
                      <td className="text-right tabular-nums">{row.netUnitsSold}</td>
                      <td className="text-right tabular-nums">{row.reorderPoint}</td>
                      <td className="whitespace-nowrap text-xs tabular-nums">{row.reorderDate ? <>{row.reorderDate}{row.reorderDate <= new Date().toISOString().slice(0, 10) ? <Badge variant="danger" className="ml-1">Order now</Badge> : null}</> : '—'}</td>
                      <td className="text-right tabular-nums font-bold">{row.recommendedQuantity}</td>
                      <td><Badge variant={PRIORITY_VARIANT[row.priority]}>{row.priority}</Badge></td>
                      <td>
                        <Badge variant={row.confidence === 'high' ? 'success' : 'warning'}>{row.confidence}</Badge>
                        {row.lowConfidenceReason ? <p className="mt-1 text-xs text-neutral-500">{row.lowConfidenceReason}</p> : null}
                      </td>
                      <td className="text-right tabular-nums">{formatCurrency(row.estimatedTotal)}</td>
                    </tr>
                    {isOpen ? (
                      <tr className="bg-neutral-50">
                        <td colSpan={canManage ? 14 : 13}>
                          <div className="grid gap-3 p-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                            <Detail label="Physical stock" value={row.physicalStock} />
                            <Detail label="Reserved stock" value={row.reservedStock} />
                            <Detail label="On open purchase orders" value={row.onOrderStock} />
                            <Detail label="Inventory position" value={row.inventoryPosition} />
                            <Detail label="Order by" value={row.reorderDate ?? '—'} />
                            <Detail label="Expected delivery" value={row.expectedDeliveryDate ?? '—'} />
                            <Detail label="Average daily demand" value={row.averageDailyDemand} />
                            <Detail label="Gross units sold" value={row.grossUnitsSold} />
                            <Detail label="Returned units" value={row.returnedUnits} />
                            <Detail label="Lead time (days)" value={row.leadTimeDays} />
                            <Detail label="Safety stock (days)" value={row.safetyStockDays} />
                            <Detail label="Target coverage (days)" value={row.targetCoverageDays} />
                            <Detail label="Minimum stock" value={row.minimumStock} />
                            <Detail label="MOQ" value={row.moq} />
                            <Detail label="Pack size" value={row.packSize} />
                            <Detail label="Target stock" value={row.targetStock} />
                            <Detail label="Unit cost" value={formatCurrency(row.unitCost)} />
                          </div>
                          <div className="px-3 pb-3">
                            <p className="mb-1 text-xs font-bold uppercase tracking-wide text-neutral-500">Explanation</p>
                            <ul className="list-disc space-y-1 pl-5 text-sm text-neutral-700">
                              {row.reasons.map((reason, index) => <li key={index}>{reason}</li>)}
                            </ul>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <p className="mt-3 text-xs text-neutral-500">Generated {new Date(initial.generatedAt).toLocaleString()}. Recommendations are advisory only; no stock or purchase orders are changed.</p>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border border-neutral-200 bg-white px-3 py-2">
      <p className="text-xs uppercase tracking-wide text-neutral-500">{label}</p>
      <p className="mt-0.5 font-semibold text-ink">{value}</p>
    </div>
  );
}
