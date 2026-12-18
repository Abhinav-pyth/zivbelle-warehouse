import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { serialize, formatCurrency, formatDate } from '@/lib/utils';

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

  return (
    <div>
      <div className="mb-4">
        <Link href="/variants" className="text-sm font-semibold text-neutral-600 hover:underline">← Variants</Link>
      </div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-ink">{v.product.name}</h1>
        <p className="mt-1 text-sm text-neutral-500">{v.product.designCode} · {v.product.category.name}</p>
        <p className="mt-2 font-mono text-lg font-bold text-neutral-700">{v.sku}</p>
        <p className="mt-1 text-sm text-neutral-600">{v.colour.name} / {v.size.label}</p>
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <span>Cost {formatCurrency(v.costPrice)}</span>
          <span>Selling {formatCurrency(v.sellingPrice)}</span>
          <span>MRP {formatCurrency(v.mrp)}</span>
          <span>Reorder level {v.reorderLevel}</span>
        </div>
        <p className="mt-2 text-sm text-neutral-600">Product: <Link href={`/products/${v.product.id}`} className="font-semibold hover:underline">{v.product.name}</Link></p>
        {v.location ? <p className="mt-1 text-sm text-neutral-600">Location: {v.location.warehouse.code} / {v.location.code}</p> : null}
        <p className="mt-2 text-xs text-neutral-500">Created {formatDate(v.createdAt, true)} · {v.isActive ? 'Active' : 'Inactive'}</p>
      </div>

      <h2 className="mb-3 text-lg font-semibold text-ink">Stock</h2>
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-neutral-200 p-4"><p className="text-xs text-neutral-500">On hand</p><p className="text-2xl font-bold">{v.balance?.onHand ?? 0}</p></div>
        <div className="rounded-xl border border-neutral-200 p-4"><p className="text-xs text-neutral-500">Reserved</p><p className="text-2xl font-bold">{v.balance?.reserved ?? 0}</p></div>
        <div className="rounded-xl border border-neutral-200 p-4"><p className="text-xs text-neutral-500">Available</p><p className="text-2xl font-bold">{(v.balance?.onHand ?? 0) - (v.balance?.reserved ?? 0)}</p></div>
        <div className="rounded-xl border border-neutral-200 p-4"><p className="text-xs text-neutral-500">Damaged</p><p className="text-2xl font-bold">{v.balance?.damaged ?? 0}</p></div>
      </div>

      {v.barcodes?.length ? (
        <div className="mt-6">
          <h2 className="mb-3 text-lg font-semibold text-ink">Barcodes</h2>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Format</th><th>Value</th><th>Print count</th><th>Last printed</th></tr></thead>
              <tbody>
                {v.barcodes.map((b: any) => (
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