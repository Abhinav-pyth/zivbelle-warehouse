import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { serialize, formatCurrency, formatDate } from '@/lib/utils';
import { formatLocation } from '@/lib/location';
import { Badge } from '@/components/ui/badge';
import { ProductQuickView } from '@/components/product-quick-view';
import { PageHeader } from '@/components/ui/feedback';
import { COST_COMPONENTS, costBreakdownTotal, landedCost } from '@/lib/cost-breakdown';

export const metadata: Metadata = { title: 'Product detail' };
export const dynamic = 'force-dynamic';

export default async function ProductDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUser('products.read');
  const { id } = await params;
  const product = await prisma.product.findFirst({
    where: { id, deletedAt: null },
    include: {
      category: true,
      manufacturer: true,
      variants: {
        where: { deletedAt: null },
        orderBy: { sku: 'asc' },
        include: { colour: true, size: true, balance: true, location: { include: { warehouse: true } } },
      },
    },
  });
  if (!product) notFound();

  const p = serialize(product);
  const extraCost = costBreakdownTotal(p);
  const actualCost = landedCost(p.costPrice, p);
  const costParts = COST_COMPONENTS.filter(({ key }) => Number(p[key]) > 0);

  return (
    <div>
      <div className="mb-4">
        <Link href="/products" className="text-sm font-semibold text-neutral-600 hover:underline">← Products</Link>
      </div>
      <PageHeader
        title={p.name}
        description={`${p.productCode}${p.aliasName ? ` · alias ${p.aliasName}` : ''} · ${p.brand} · ${p.category.name} · Design ${p.designCode}`}
        actions={<Badge variant={p.isActive ? 'success' : 'muted'}>{p.isActive ? 'Active' : 'Inactive'}</Badge>}
      />
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start">
        {p.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.imageUrl} alt={p.name} className="h-28 w-28 rounded-xl object-cover" loading="lazy" decoding="async" />
        ) : (
          <div className="h-28 w-28 rounded-xl bg-neutral-100" />
        )}
        <div>
          <div className="flex flex-wrap gap-2 text-sm text-neutral-700">
            <span>Base cost {formatCurrency(p.costPrice)}</span>
            <span>Extra cost {formatCurrency(extraCost)}</span>
            <span><strong className="font-semibold text-ink">Actual cost {formatCurrency(actualCost)}</strong></span>
            <span>Selling {formatCurrency(p.sellingPrice)}</span>
            <span>MRP {formatCurrency(p.mrp)}</span>
            <span>HSN {p.hsnCode} · GST {p.gstRate}%</span>
          </div>
          {costParts.length ? <p className="mt-2 text-xs text-neutral-500">Breakdown: {costParts.map(({ key, label }) => `${label} ${formatCurrency(Number(p[key]))}`).join(' · ')}</p> : null}
          {p.manufacturer ? <p className="mt-2 text-sm text-neutral-600">Manufacturer: <Link href={`/manufacturers`} className="font-semibold hover:underline">{p.manufacturer.name}</Link></p> : null}
          {p.description ? <p className="mt-2 text-sm text-neutral-600">{p.description}</p> : null}
          <p className="mt-2 text-xs text-neutral-500">Created {formatDate(p.createdAt, true)}</p>
        </div>
      </div>

      <h2 className="mb-3 text-base font-semibold tracking-tight text-ink">Variants ({p.variants.length})</h2>
      <div className="table-wrap">
        <table className="data-table">
          <thead><tr><th>SKU</th><th>Colour</th><th>Size</th><th className="text-right">On hand</th><th className="text-right">Reserved</th><th className="text-right">Available</th><th>Location</th><th>Status</th></tr></thead>
          <tbody>
            {p.variants.map((v) => (
              <tr key={v.id}>
                <td><ProductQuickView variantId={v.id}><Link href={`/variants/${v.id}`} className="font-mono text-xs font-bold hover:underline">{v.sku}</Link></ProductQuickView></td>
                <td>{v.colour.name}</td>
                <td>{v.size.label}</td>
                <td className="text-right tabular-nums">{v.balance?.onHand ?? 0}</td>
                <td className="text-right tabular-nums">{v.balance?.reserved ?? 0}</td>
                <td className="text-right tabular-nums">{(v.balance?.onHand ?? 0) - (v.balance?.reserved ?? 0)}</td>
                <td className="text-xs">{formatLocation(v.location) ?? '—'}</td>
                <td>{v.isActive ? 'Active' : 'Inactive'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}