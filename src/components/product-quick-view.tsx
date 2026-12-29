'use client';

import * as React from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { ExternalLink } from 'lucide-react';
import { apiFetch } from '@/lib/client';
import { cn, formatCurrency, formatDate } from '@/lib/utils';
import { COST_COMPONENTS, costBreakdownTotal, type CostComponentKey } from '@/lib/cost-breakdown';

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
  costBreakdown?: Partial<Record<CostComponentKey, number>>;
  actualCost?: number;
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
const CARD_MAX_WIDTH = 360;
const CARD_DEFAULT_HEIGHT = 420;
const VIEWPORT_MARGIN = 8;

interface QuickViewPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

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
  const cardId = React.useId();
  const [open, setOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [data, setData] = React.useState<QuickViewData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [attempt, setAttempt] = React.useState(0);
  const [pos, setPos] = React.useState<QuickViewPosition>({
    top: 0,
    left: 0,
    width: CARD_MAX_WIDTH,
    maxHeight: CARD_DEFAULT_HEIGHT,
    placement: 'bottom',
  });

  const openTimer = React.useRef<number | null>(null);
  const closeTimer = React.useRef<number | null>(null);
  const suppressFocusOpen = React.useRef(false);

  const focusTrigger = React.useCallback(() => {
    // Restoring focus must not re-open the card through the focus handler.
    suppressFocusOpen.current = true;
    triggerRef.current?.focus({ preventScroll: true });
    suppressFocusOpen.current = false;
  }, []);

  const clearTimers = React.useCallback(() => {
    if (openTimer.current) { window.clearTimeout(openTimer.current); openTimer.current = null; }
    if (closeTimer.current) { window.clearTimeout(closeTimer.current); closeTimer.current = null; }
  }, []);

  const computePos = React.useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = VIEWPORT_MARGIN;
    const width = Math.max(0, Math.min(CARD_MAX_WIDTH, vw - margin * 2));
    const naturalHeight = cardRef.current?.offsetHeight || CARD_DEFAULT_HEIGHT;
    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;

    let placement: 'bottom' | 'top' = 'bottom';
    if (spaceBelow >= naturalHeight) placement = 'bottom';
    else if (spaceAbove >= naturalHeight) placement = 'top';
    else if (spaceAbove > spaceBelow) placement = 'top';

    const available = placement === 'bottom' ? spaceBelow : spaceAbove;
    const maxHeight = Math.max(120, Math.min(naturalHeight, available, vh - margin * 2));
    const height = Math.min(naturalHeight, maxHeight);

    let top = placement === 'bottom' ? rect.bottom + margin : rect.top - margin - height;
    top = Math.max(margin, Math.min(top, vh - margin - height));
    const left = Math.max(margin, Math.min(rect.left, vw - margin - width));

    setPos((prev) =>
      prev.top === top && prev.left === left && prev.width === width && prev.maxHeight === maxHeight && prev.placement === placement
        ? prev
        : { top, left, width, maxHeight, placement }
    );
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

  // Clear stale details when the target changes
  React.useEffect(() => {
    setData(null);
    setError(null);
  }, [productId, variantId]);

  // Fetch data when opened (and on retry)
  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchQuickView(productId, variantId)
      .then((d) => { if (!cancelled) { setData(d); setLoading(false); } })
      .catch((e) => { if (!cancelled) { setError(e instanceof Error ? e.message : 'Failed to load'); setLoading(false); } });
    return () => { cancelled = true; };
  }, [open, productId, variantId, attempt]);

  // Re-measure after the card content changes size
  React.useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => computePos());
    return () => window.cancelAnimationFrame(frame);
  }, [open, loading, data, error, computePos]);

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

  // Close when pointer goes down outside, or when Escape is pressed
  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: Event) => {
      const target = e.target as Node | null;
      if (target && (cardRef.current?.contains(target) || triggerRef.current?.contains(target))) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const focusInCard = !!cardRef.current?.contains(document.activeElement);
      setOpen(false);
      if (focusInCard) focusTrigger();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, focusTrigger]);

  const closeIfFocusLeft = React.useCallback((relatedTarget: EventTarget | null) => {
    const next = relatedTarget as Node | null;
    if (next && (cardRef.current?.contains(next) || triggerRef.current?.contains(next))) return;
    window.setTimeout(() => {
      const active = document.activeElement;
      if (active && (cardRef.current?.contains(active) || triggerRef.current?.contains(active))) return;
      // A control inside the card may unmount (for example Retry); keep the card open.
      if (!active || active === document.body) return;
      setOpen(false);
    }, 0);
  }, []);

  // Mobile/tap/click toggle
  function handleClick(e: React.MouseEvent) {
    const target = e.target as HTMLElement;
    if (target.closest('a, button')) return;
    e.preventDefault();
    if (open) setOpen(false);
    else {
      doOpen();
      window.requestAnimationFrame(() => cardRef.current?.focus({ preventScroll: true }));
    }
  }

  function handleTriggerKeyDown(e: React.KeyboardEvent<HTMLSpanElement>) {
    const target = e.target as HTMLElement;
    if (target !== e.currentTarget && target.closest('a, button')) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (open) setOpen(false);
      else {
        doOpen();
        window.requestAnimationFrame(() => cardRef.current?.focus({ preventScroll: true }));
      }
    }
  }

  const handleMouseEnterTrigger = () => scheduleOpen();
  const handleMouseLeaveTrigger = () => scheduleClose();
  const handleMouseEnterCard = () => clearTimers();
  const handleMouseLeaveCard = () => scheduleClose();
  const handleFocus = (e: React.FocusEvent<HTMLSpanElement>) => {
    if (suppressFocusOpen.current) return;
    // Open on keyboard focus only; mouse/touch focus is handled by click and hover.
    if (!e.currentTarget.matches(':focus-visible')) return;
    doOpen();
  };
  const handleBlur = (e: React.FocusEvent) => closeIfFocusLeft(e.relatedTarget);
  const handleRetry = () => {
    setData(null);
    setError(null);
    setAttempt((n) => n + 1);
  };

  const detailsHref = data
    ? data.kind === 'variant'
      ? `/variants/${data.variant!.id}`
      : `/products/${data.product.id}`
    : (variantId ? `/variants/${variantId}` : productId ? `/products/${productId}` : '#');

  const cardLabel = data?.product.name ? `Product details: ${data.product.name}` : 'Product quick view';

  const card = open ? (
    <div
      ref={cardRef}
      id={cardId}
      role="dialog"
      aria-label={cardLabel}
      aria-modal={false}
      aria-busy={loading}
      tabIndex={-1}
      onMouseEnter={handleMouseEnterCard}
      onMouseLeave={handleMouseLeaveCard}
      onFocus={handleMouseEnterCard}
      onBlur={handleBlur}
      style={{
        position: 'fixed',
        top: pos.top,
        left: pos.left,
        width: pos.width,
        maxHeight: pos.maxHeight,
        zIndex: 1000,
      }}
      className="animate-fade-in flex flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-2xl outline-none"
    >
      {loading && !data ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-4" role="status" aria-live="polite">
          <span className="sr-only">Loading product details…</span>
          <div className="space-y-3">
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
        </div>
      ) : error ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-4 text-sm text-red-600" role="alert">
          <p className="break-words">{error}</p>
          <button
            type="button"
            onClick={handleRetry}
            className="mt-2 rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-semibold text-ink hover:bg-neutral-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ink/40"
          >
            Retry
          </button>
        </div>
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
        onKeyDown={handleTriggerKeyDown}
        tabIndex={0}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? cardId : undefined}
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
  const breakdownTotal = p.costBreakdown ? costBreakdownTotal(p.costBreakdown) : 0;
  const img = v?.imageUrl ?? p.imageUrl;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      <div className="flex gap-3">
        {img ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={img} alt={p.name} className="h-16 w-16 rounded-lg border border-neutral-200 object-cover" loading="lazy" decoding="async" />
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
            <Row label="Actual cost" value={formatCurrency(v ? v.costPrice : (p.actualCost ?? p.costPrice))} />
            {v?.unitCost !== undefined && v.unitCost !== null ? <Row label="Unit cost" value={formatCurrency(v.unitCost)} /> : null}
          </>
        ) : null}
        {data.permissions.cost && p.costBreakdown ? (
          <div className="mt-2 space-y-1.5 rounded-lg bg-neutral-50 px-2.5 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">Cost breakdown</p>
            <Row label="Base cost" value={formatCurrency(p.costPrice)} />
            {COST_COMPONENTS.map(({ key, label }) => {
              const value = p.costBreakdown?.[key] ?? 0;
              return value > 0 ? <Row key={key} label={label} value={formatCurrency(value)} /> : null;
            })}
            <Row label="Extra cost total" value={formatCurrency(breakdownTotal)} />
            {p.actualCost !== undefined ? <Row label="Product actual cost" value={<strong>{formatCurrency(p.actualCost)}</strong>} /> : null}
            {v && v.costPrice !== undefined ? <Row label="This SKU actual cost" value={<strong>{formatCurrency(v.costPrice)}</strong>} /> : null}
          </div>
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
