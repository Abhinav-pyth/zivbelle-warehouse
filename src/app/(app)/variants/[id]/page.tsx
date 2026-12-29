import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { serialize, formatCurrency, formatDate } from '@/lib/utils';
import { formatLocation } from '@/lib/location';
import { Badge } from '@/components/ui/badge';
import { ProductQuickView } from '@/components/product-quick-view';
import { Card, CardContent } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/feedback';
import { COST_COMPONENTS, costBreakdownTotal, landedCost } from '@/lib/cost-breakdown';

export const metadata: Metadata = { title: 'Variant detail' };
export const dynamic = 'force-dynamic';

export default async function VariantDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUser('products.read');
  const { id } = await params;
  const variant = await prisma.productVariant.findFirst({
    where: { id, deletedAt: null },
    include: {
      product: { include: { category: true, manufacturer: true } },
      colour: true,
      size: true,
      balance: true,
      location: { include: { warehouse: true } },
      barcodes: true,
    },
  });
  if (!variant) notFound();

  const v = serialize(variant);
  const productBreakdown = COST_COMPONENTS.filter(({ key }) => Number(v.product[key]) > 0);
  const productExtraCost = costBreakdownTotal(v.product);
  const productActualCost = landedCost(Number(v.product.costPrice), v.product);

  return (
    <div>
      <div className="mb-4">
        <Link href="/variants" className="text-sm font-semibold text-neutral-600 hover:underline">← Variants</Link>
      </div>
      <PageHeader
        title={v.product.name}
        description={`${v.product.designCode} · ${v.product.category.name} · ${v.colour.name} / ${v.size.label}`}
        actions={<Badge variant={v.isActive ? 'success' : 'muted'}>{v.isActive ? 'Active' : 'Inactive'}</Badge>}
      />
      <div className="mb-6">
        <p className="font-mono text-lg font-bold text-neutral-700">{v.sku}</p>
        <div className="mt-3 flex flex-wrap gap-2 text-sm text-neutral-700">
          <span><strong className="font-semibold text-ink">Actual cost {formatCurrency(v.costPrice)}</strong></span>
          <span>Selling {formatCurrency(v.sellingPrice)}</span>
          <span>MRP {formatCurrency(v.mrp)}</span>
          <span>Reorder level {v.reorderLevel}</span>
        </div>
        <div className="mt-4 max-w-md rounded-xl border border-neutral-200 bg-neutral-50/60 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Cost breakdown</p>
          <div className="mt-2 space-y-1.5 text-sm">
            <div className="flex justify-between gap-3"><span className="text-neutral-500">Base cost</span><span className="font-medium text-ink">{formatCurrency(v.product.costPrice)}</span></div>
            {productBreakdown.map(({ key, label }) => (
              <div key={key} className="flex justify-between gap-3"><span className="text-neutral-500">{label}</span><span className="font-medium text-ink">{formatCurrency(Number(v.product[key]))}</span></div>
            ))}
            <div className="flex justify-between gap-3 border-t border-neutral-200 pt-1.5"><span className="text-neutral-500">Extra cost total</span><span className="font-medium text-ink">{formatCurrency(productExtraCost)}</span></div>
            <div className="flex justify-between gap-3"><span className="text-neutral-500">Product actual cost</span><span className="font-semibold text-ink">{formatCurrency(productActualCost)}</span></div>
            <div className="flex justify-between gap-3"><span className="text-neutral-500">This SKU actual cost</span><span className="font-semibold text-ink">{formatCurrency(v.costPrice)}</span></div>
          </div>
          {productBreakdown.length === 0 ? <p className="mt-2 text-xs text-neutral-500">No extra costs recorded on this product.</p> : null}
        </div>
        <p className="mt-2 text-sm text-neutral-600">Product: <ProductQuickView variantId={v.id}><Link href={`/products/${v.product.id}`} className="font-semibold hover:underline">{v.product.name}</Link></ProductQuickView></p>
        {v.location ? <p className="mt-1 text-sm text-neutral-600">Picking location: {formatLocation(v.location)}</p> : null}
        <p className="mt-2 text-xs text-neutral-500">Created {formatDate(v.createdAt, true)}</p>
      </div>

      <h2 className="mb-3 text-base font-semibold tracking-tight text-ink">Stock</h2>
      <div className="grid gap-3 sm:grid-cols-4">
        <Card><CardContent className="px-4 py-3.5"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">On hand</p><p className="mt-1 text-2xl font-bold tabular-nums text-ink">{v.balance?.onHand ?? 0}</p></CardContent></Card>
        <Card><CardContent className="px-4 py-3.5"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Reserved</p><p className="mt-1 text-2xl font-bold tabular-nums text-ink">{v.balance?.reserved ?? 0}</p></CardContent></Card>
        <Card><CardContent className="px-4 py-3.5"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Available</p><p className="mt-1 text-2xl font-bold tabular-nums text-ink">{(v.balance?.onHand ?? 0) - (v.balance?.reserved ?? 0)}</p></CardContent></Card>
        <Card><CardContent className="px-4 py-3.5"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Damaged</p><p className="mt-1 text-2xl font-bold tabular-nums text-ink">{v.balance?.damaged ?? 0}</p></CardContent></Card>
        <Card><CardContent className="px-4 py-3.5"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Quality hold</p><p className="mt-1 text-2xl font-bold tabular-nums text-ink">{v.balance?.qualityHold ?? 0}</p></CardContent></Card>
        <Card><CardContent className="px-4 py-3.5"><p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Physical total</p><p className="mt-1 text-2xl font-bold tabular-nums text-ink">{(v.balance?.onHand ?? 0) + (v.balance?.damaged ?? 0) + (v.balance?.qualityHold ?? 0)}</p></CardContent></Card>
      </div>

      {v.barcodes?.length ? (
        <div className="mt-6">
          <h2 className="mb-3 text-base font-semibold tracking-tight text-ink">Barcodes</h2>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Format</th><th>Value</th><th>Print count</th><th>Last printed</th></tr></thead>
              <tbody>
                {v.barcodes.map((b) => (
                  <tr key={b.id}>
                    <td>{b.format}</td>
                    <td className="font-mono text-xs">{b.value}</td>
                    <td className="text-right tabular-nums">{b.printCount}</td>
                    <td className="text-xs">{b.lastPrintedAt ? formatDate(b.lastPrintedAt, true) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}