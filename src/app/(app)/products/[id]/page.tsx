import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { serialize, formatCurrency, formatDate } from '@/lib/utils';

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

  return (
    <div>
      <div className="mb-4">
        <Link href="/products" className="text-sm font-semibold text-neutral-600 hover:underline">← Products</Link>
      </div>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start">
        {p.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.imageUrl} alt={p.name} className="h-28 w-28 rounded-xl object-cover" />
        ) : (
          <div className="h-28 w-28 rounded-xl bg-neutral-100" />
        )}
        <div>
          <h1 className="text-2xl font-bold text-ink">{p.name}</h1>
          <p className="mt-1 text-sm text-neutral-500">{p.productCode} · {p.brand} · {p.category.name}</p>
          <p className="mt-1 font-mono text-sm font-semibold text-neutral-700">{p.designCode}</p>
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            <span>Cost {formatCurrency(p.costPrice)}</span>
            <span>Selling {formatCurrency(p.sellingPrice)}</span>
            <span>MRP {formatCurrency(p.mrp)}</span>
            <span>HSN {p.hsnCode} · GST {p.gstRate}%</span>
          </div>
          {p.manufacturer ? <p className="mt-2 text-sm text-neutral-600">Manufacturer: <Link href={`/manufacturers`} className="font-semibold hover:underline">{p.manufacturer.name}</Link></p> : null}
          {p.description ? <p className="mt-2 text-sm text-neutral-600">{p.description}</p> : null}
          <p className="mt-2 text-xs text-neutral-500">Created {formatDate(p.createdAt, true)} · {p.isActive ? 'Active' : 'Inactive'}</p>
        </div>
      </div>

      <h2 className="mb-3 text-lg font-semibold text-ink">Variants ({p.variants.length})</h2>
      <div className="table-wrap">
        <table className="data-table">
          <thead><tr><th>SKU</th><th>Colour</th><th>Size</th><th className="text-right">On hand</th><th className="text-right">Reserved</th><th className="text-right">Available</th><th>Location</th><th>Status</th></tr></thead>
          <tbody>
            {p.variants.map((v: any) => (
              <tr key={v.id}>
                <td><Link href={`/variants/${v.id}`} className="font-mono text-xs font-bold hover:underline">{v.sku}</Link></td>
                <td>{v.colour.name}</td>
                <td>{v.size.label}</td>
                <td className="text-right tabular-nums">{v.balance?.onHand ?? 0}</td>
                <td className="text-right tabular-nums">{v.balance?.reserved ?? 0}</td>
                <td className="text-right tabular-nums">{(v.balance?.onHand ?? 0) - (v.balance?.reserved ?? 0)}</td>
                <td className="text-xs">{v.location ? `${v.location.warehouse.code} / ${v.location.code}` : '—'}</td>
                <td>{v.isActive ? 'Active' : 'Inactive'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}