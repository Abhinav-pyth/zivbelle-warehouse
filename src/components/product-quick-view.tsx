'use client';

import * as React from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { ExternalLink } from 'lucide-react';
import { apiFetch } from '@/lib/client';
import { cn, formatCurrency, formatDate } from '@/lib/utils';

interface QuickViewProduct {
  id: string;
  productCode: string;
  aliasName: string | null;
  name: string;
  designCode: string;
  category: string;
  brand: string;
  manufacturer: string | null;
  status: string;
  imageUrl: string | null;
  description?: string | null;
  hsnCode: string;
  gstRate: number;
  sellingPrice: number;
  mrp: number;
  costPrice?: number;
  variantCount: number;
  activeVariantCount?: number;
  totalStock?: number;
  availableStock?: number;
  reorderLevel?: number;
  stockStatus?: string;
  lastMovementAt?: string | null;
  lastMovementType?: string | null;
}

interface QuickViewVariant {
  id: string;
  sku: string;
  barcodeValue: string;
  gtin: string | null;
  colour: string;
  size: string;
  imageUrl: string | null;
  sellingPrice: number;
  mrp: number | null;
  reorderLevel: number;
  reorderEnabled: boolean;
  discontinued: boolean;
  isActive: boolean;
  location: string | null;
  preferredSupplier: string | null;
  onHand: number;
  reserved: number;
  available: number;
  damaged: number;
  totalReceived: number;
  totalSold: number;
  totalReturned: number;
  incoming: number;
  stockStatus: string;
  lastMovementAt: string | null;
  lastMovementType: string | null;
  costPrice?: number;
  unitCost?: number | null;
}

interface QuickViewData {
  kind: 'product' | 'variant';
  product: QuickViewProduct;
  variant?: QuickViewVariant;
  recentSales: { quantity: number; periodDays: number };
  permissions: { cost: boolean; supplier: boolean };
}

const CACHE_TTL_MS = 30_000;
const cache = new Map<string, { data: QuickViewData; ts: number }>();

function cacheKey(productId?: string, variantId?: string) {
  return variantId ? `v:${variantId}` : `p:${productId}`;
}

async function fetchQuickView(productId?: string, variantId?: string): Promise<QuickViewData> {
  const key = cacheKey(productId, variantId);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.ts < CACHE_TTL_MS) return hit.data;
  const params = new URLSearchParams();
  if (productId) params.set('productId', productId);
  if (variantId) params.set('variantId', variantId);
  const data = await apiFetch<QuickViewData>(`/api/products/quick-view?${params.toString()}`);
  cache.set(key, { data, ts: Date.now() });
  return data;
}

export function invalidateProductQuickView(productId?: string, variantId?: string) {
  if (productId) cache.delete(`p:${productId}`);
  if (variantId) cache.delete(`v:${variantId}`);
}

const HOVER_OPEN_DELAY = 300;
const CLOSE_DELAY = 150;

export function ProductQuickView({
  productId,
  variantId,
  children,
  className,
}: {
  productId?: string;
  variantId?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const triggerRef = React.useRef<HTMLSpanElement>(null);
  const cardRef = React.useRef<HTMLDivElement>(null);
  const [open, setOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [data, setData] = React.useState<QuickViewData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pos, setPos] = React.useState<{ top: number; left: number; placement: 'bottom' | 'top' }>({ top: 0, left: 0, placement: 'bottom' });

  const openTimer = React.useRef<number | null>(null);
  const closeTimer = React.useRef<number | null>(null);

  const clearTimers = React.useCallback(() => {
    if (openTimer.current) { window.clearTimeout(openTimer.current); openTimer.current = null; }
    if (closeTimer.current) { window.clearTimeout(closeTimer.current); closeTimer.current = null; }
  }, []);

  const computePos = React.useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cardWidth = 360;
    const cardHeight = 420;
    const margin = 8;
    let placement: 'bottom' | 'top' = 'bottom';
    let top = rect.bottom + margin;
    if (top + cardHeight > window.innerHeight - margin) {
      placement = 'top';
      top = rect.top - cardHeight - margin;
      if (top < margin) { top = margin; placement = 'bottom'; }
    }
    let left = rect.left;
    if (left + cardWidth > window.innerWidth - margin) left = window.innerWidth - cardWidth - margin;
    if (left < margin) left = margin;
    setPos({ top, left, placement });
  }, []);

  const doOpen = React.useCallback(() => {
    clearTimers();
    computePos();
    setOpen(true);
  }, [clearTimers, computePos]);

  const scheduleOpen = React.useCallback(() => {
    clearTimers();
    openTimer.current = window.setTimeout(() => {
      doOpen();
    }, HOVER_OPEN_DELAY);
  }, [clearTimers, doOpen]);

  const scheduleClose = React.useCallback(() => {
    clearTimers();
    closeTimer.current = window.setTimeout(() => {
      setOpen(false);
    }, CLOSE_DELAY);
  }, [clearTimers]);

  // Fetch data when opened
  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchQuickView(productId, variantId)
      .then((d) => { if (!cancelled) { setData(d); setLoading(false); } })
      .catch((e) => { if (!cancelled) { setError(e instanceof Error ? e.message : 'Failed to load'); setLoading(false); } });
    return () => { cancelled = true; };
  }, [open, productId, variantId]);

  // Reposition on scroll/resize while open
  React.useEffect(() => {
    if (!open) return;
    const handler = () => computePos();
    window.addEventListener('scroll', handler, true);
    window.addEventListener('resize', handler);
    return () => {
      window.removeEventListener('scroll', handler, true);
      window.removeEventListener('resize', handler);
    };
  }, [open, computePos]);

  // Escape to close
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  // Mobile/tap toggle
  function handleClick(e: React.MouseEvent) {
    const target = e.target as HTMLElement;
    if (target.closest('a, button')) return;
    e.preventDefault();
    if (open) setOpen(false);
    else { computePos(); setOpen(true); }
  }

  const handleMouseEnterTrigger = () => scheduleOpen();
  const handleMouseLeaveTrigger = () => scheduleClose();
  const handleMouseEnterCard = () => clearTimers();
  const handleMouseLeaveCard = () => scheduleClose();
  const handleFocus = () => { computePos(); setOpen(true); };
  const handleBlur = (e: React.FocusEvent) => {
    if (!cardRef.current?.contains(e.relatedTarget as Node) && !triggerRef.current?.contains(e.relatedTarget as Node)) {
      setOpen(false);
    }
  };

  const detailsHref = data
    ? data.kind === 'variant'
      ? `/variants/${data.variant!.id}`
      : `/products/${data.product.id}`
    : (variantId ? `/variants/${variantId}` : productId ? `/products/${productId}` : '#');

  const card = open ? (
    <div
      ref={cardRef}
      role="tooltip"
      onMouseEnter={handleMouseEnterCard}
      onMouseLeave={handleMouseLeaveCard}
      style={{ position: 'fixed', top: pos.top, left: pos.left, width: 360, zIndex: 1000 }}
      className="animate-fade-in rounded-xl border border-neutral-200 bg-white shadow-2xl"
    >
      {loading && !data ? (
        <div className="space-y-3 p-4">
          <div className="flex items-center gap-3">
            <div className="h-14 w-14 animate-pulse rounded-lg bg-neutral-200" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-3/4 animate-pulse rounded bg-neutral-200" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-neutral-200" />
            </div>
          </div>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-3 w-full animate-pulse rounded bg-neutral-100" />
          ))}
        </div>
      ) : error ? (
        <div className="p-4 text-sm text-red-600">{error}</div>
      ) : data ? (
        <QuickViewBody data={data} detailsHref={detailsHref} />
      ) : null}
    </div>
  ) : null;

  return (
    <>
      <span
        ref={triggerRef}
        className={cn('inline-block cursor-help', className)}
        onMouseEnter={handleMouseEnterTrigger}
        onMouseLeave={handleMouseLeaveTrigger}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onClick={handleClick}
        tabIndex={0}
        aria-haspopup="dialog"
      >
        {children}
      </span>
      {typeof document !== 'undefined' ? createPortal(card, document.body) : null}
    </>
  );
}

function StockBadge({ status }: { status: string }) {
  const s = status.toLowerCase();
  const cls = s === 'out_of_stock' ? 'bg-red-100 text-red-700' : s === 'low_stock' ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700';
  const label = s === 'out_of_stock' ? 'Out of Stock' : s === 'low_stock' ? 'Low Stock' : 'In Stock';
  return <span className={cn('inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold', cls)}>{label}</span>;
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  if (value === null || value === undefined || value === '' || value === '—') return null;
  return (
    <div className="flex items-start justify-between gap-3 text-xs">
      <span className="text-neutral-500">{label}</span>
      <span className="text-right font-medium text-neutral-900">{value}</span>
    </div>
  );
}

function QuickViewBody({ data, detailsHref }: { data: QuickViewData; detailsHref: string }) {
  const p = data.product;
  const v = data.variant;
  const img = v?.imageUrl ?? p.imageUrl;
  return (
    <div className="max-h-[70vh] overflow-y-auto p-4">
      <div className="flex gap-3">
        {img ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={img} alt={p.name} className="h-16 w-16 rounded-lg border border-neutral-200 object-cover" />
        ) : (
          <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-dashed border-neutral-300 bg-neutral-50 text-[10px] text-neutral-400">No image</div>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink">{p.name}</p>
          <p className="text-xs text-neutral-500">{p.designCode} · {p.productCode}</p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <StockBadge status={v ? v.stockStatus : (p.stockStatus ?? 'in_stock')} />
            <span className={cn('text-[10px] font-semibold', p.status === 'Active' ? 'text-emerald-600' : 'text-neutral-500')}>{p.status}</span>
          </div>
        </div>
      </div>

      <div className="mt-3 space-y-1.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">Product identity</p>
        <Row label="Category" value={p.category} />
        <Row label="Brand" value={p.brand} />
        <Row label="Manufacturer" value={p.manufacturer} />
        <Row label="Product ID" value={p.productCode} />
        <Row label="Design code" value={p.designCode} />
        <Row label="Alias" value={p.aliasName} />
        <Row label="Variants" value={`${p.variantCount}${p.activeVariantCount !== undefined ? ` (${p.activeVariantCount} active)` : ''}`} />
      </div>

      {v ? (
        <div className="mt-3 space-y-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">Variant</p>
          <Row label="Colour / Size" value={`${v.colour} / ${v.size}`} />
          <Row label="Variant SKU" value={v.sku} />
          <Row label="Barcode" value={v.barcodeValue} />
          {v.gtin ? <Row label="GTIN" value={v.gtin} /> : null}
          {v.preferredSupplier ? <Row label="Preferred supplier" value={v.preferredSupplier} /> : null}
        </div>
      ) : null}

      <div className="mt-3 space-y-1.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">Pricing</p>
        {data.permissions.cost ? (
          <>
            <Row label="Purchase cost" value={formatCurrency(v ? v.costPrice : p.costPrice)} />
            {v?.unitCost !== undefined && v.unitCost !== null ? <Row label="Unit cost" value={formatCurrency(v.unitCost)} /> : null}
          </>
        ) : null}
        <Row label="Selling price" value={formatCurrency(v ? v.sellingPrice : p.sellingPrice)} />
        <Row label="MRP" value={formatCurrency(v ? (v.mrp ?? p.mrp) : p.mrp)} />
        <Row label="GST rate" value={`${p.gstRate}%`} />
        <Row label="HSN code" value={p.hsnCode} />
      </div>

      <div className="mt-3 space-y-1.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">Live inventory</p>
        {v ? (
          <>
            <Row label="Physical stock" value={v.onHand} />
            <Row label="Reserved" value={v.reserved} />
            <Row label="Available" value={v.available} />
            <Row label="Damaged" value={v.damaged} />
            <Row label="Incoming" value={v.incoming > 0 ? v.incoming : null} />
            <Row label="Reorder level" value={v.reorderLevel} />
            <Row label="Location" value={v.location} />
          </>
        ) : (
          <>
            <Row label="Total stock" value={p.totalStock} />
            <Row label="Available" value={p.availableStock} />
            <Row label="Reorder level" value={p.reorderLevel} />
          </>
        )}
      </div>

      <div className="mt-3 space-y-1.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">Additional</p>
        <Row label="Recent sales" value={`${data.recentSales.quantity} units (${data.recentSales.periodDays}d)`} />
        {(v ? v.lastMovementAt : p.lastMovementAt) ? (
          <Row label="Last movement" value={formatDate(v ? v.lastMovementAt : p.lastMovementAt, true)} />
        ) : null}
      </div>

      <div className="mt-4 border-t border-neutral-100 pt-3">
        <Link href={detailsHref} className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink hover:underline">
          <ExternalLink className="h-3.5 w-3.5" /> Open full details
        </Link>
      </div>
    </div>
  );
}
