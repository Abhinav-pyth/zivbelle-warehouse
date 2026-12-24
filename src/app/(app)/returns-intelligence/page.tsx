import type { Metadata } from 'next';
import Link from 'next/link';
import { requirePageUser } from '@/lib/auth';
import { parseDateRange } from '@/lib/dashboard';
import { getReturnsIntelligence, MIN_RATE_SAMPLE, type ProductRateRow, type SizeRateRow } from '@/lib/returns-intelligence';
import { formatCurrency } from '@/lib/utils';
import { ProductQuickView } from '@/components/product-quick-view';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/feedback';

export const metadata: Metadata = { title: 'Returns Intelligence' };
export const dynamic = 'force-dynamic';

const EMPTY = <p className="px-4 py-6 text-center text-sm text-neutral-500">No data for the selected period.</p>;

function rateText(rate: number | null) {
  return rate === null ? '—' : `${rate.toFixed(1)}%`;
}

function rateClass(rate: number | null) {
  if (rate === null) return 'text-neutral-400';
  return rate >= 20 ? 'text-red-700 font-bold' : rate >= 10 ? 'text-amber-700 font-semibold' : 'text-neutral-700';
}

function ProductTable({ rows }: { rows: ProductRateRow[] }) {
  if (rows.length === 0) return EMPTY;
  return (
    <div className="overflow-x-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th>Product</th><th>Category</th><th>Manufacturer</th><th className="text-right">Sold</th>
            <th className="text-right">Returned</th><th className="text-right">Return rate</th><th>Main reason</th><th className="text-right">Est. cost</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.productId}>
              <td><Link href={`/products/${r.productId}`} className="font-semibold hover:underline">{r.productName}</Link><p className="text-xs text-neutral-500">Design {r.designCode}</p></td>
              <td className="text-xs">{r.category}</td>
              <td className="text-xs">{r.manufacturer ?? '—'}</td>
              <td className="text-right tabular-nums">{r.soldUnits}</td>
              <td className="text-right tabular-nums">{r.returnedUnits}</td>
              <td className={`text-right tabular-nums ${rateClass(r.returnRate)}`}>{rateText(r.returnRate)}</td>
              <td className="text-xs">{r.mainReason}</td>
              <td className="text-right tabular-nums">{formatCurrency(r.estimatedCost)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SizeTable({ rows }: { rows: SizeRateRow[] }) {
  if (rows.length === 0) return EMPTY;
  return (
    <div className="overflow-x-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th>Product</th><th>Size</th><th className="text-right">Sold</th>
            <th className="text-right">Returned</th><th className="text-right">Return rate</th><th>Main reason</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.productId}|${r.size}`}>
              <td><Link href={`/products/${r.productId}`} className="font-semibold hover:underline">{r.productName}</Link><p className="text-xs text-neutral-500">Design {r.designCode}</p></td>
              <td className="font-medium">{r.size}</td>
              <td className="text-right tabular-nums">{r.soldUnits}</td>
              <td className="text-right tabular-nums">{r.returnedUnits}</td>
              <td className={`text-right tabular-nums ${rateClass(r.returnRate)}`}>{rateText(r.returnRate)}</td>
              <td className="text-xs">{r.mainReason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function ReturnsIntelligencePage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; search?: string }> }) {
  await requirePageUser('returns.read');
  const sp = await searchParams;
  const range = parseDateRange(sp.from, sp.to, 30);
  const search = (sp.search ?? '').trim();
  const data = await getReturnsIntelligence(range.from, range.to, search);

  const cards = [
    { label: 'Delivered units sold', value: String(data.soldUnits) },
    { label: 'Returned units', value: String(data.returnedUnits) },
    { label: 'Return rate', value: rateText(data.returnRate) },
    { label: 'Damaged units', value: String(data.damagedUnits) },
    { label: 'Quality defect returns', value: String(data.defectUnits) },
    { label: 'Estimated return cost', value: formatCurrency(data.estimatedCost) },
  ];

  return (
    <div>
      <PageHeader
        title="Returns Intelligence"
        description="See which products and sizes come back most often, and why. Only delivered orders are counted."
      />

      <form method="get" className="mb-5 flex flex-wrap items-end gap-3 rounded-xl border border-neutral-200 bg-white p-4">
        <div>
          <label htmlFor="ri-from" className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-neutral-500">From</label>
          <Input id="ri-from" type="date" name="from" defaultValue={range.fromParam} />
        </div>
        <div>
          <label htmlFor="ri-to" className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-neutral-500">To</label>
          <Input id="ri-to" type="date" name="to" defaultValue={range.toParam} />
        </div>
        <div className="min-w-[220px] flex-1">
          <label htmlFor="ri-search" className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Search</label>
          <Input id="ri-search" name="search" defaultValue={search} placeholder="Product, design, SKU, size, category or manufacturer" />
        </div>
        <Button type="submit" variant="secondary">Apply</Button>
        {search ? <Link href={`/returns-intelligence?from=${range.fromParam}&to=${range.toParam}`} className={buttonVariants({ variant: 'ghost' })}>Clear</Link> : null}
      </form>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        {cards.map((c) => (
          <div key={c.label} className="rounded-xl border border-neutral-200 bg-white p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">{c.label}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{c.value}</p>
          </div>
        ))}
      </div>

      <p className="mb-5 text-xs text-neutral-500">
        Sold units come from delivered orders in the period. Returned units come from non-rejected returns on delivered orders requested in the period.
        A return rate is shown only when at least {MIN_RATE_SAMPLE} units were sold. Estimated cost uses the variant cost price, not the refund amount.
        {data.unclassifiedUnits > 0 ? ` ${data.unclassifiedUnits} returned unit(s) have no reason code (not classified).` : ''}
      </p>

      <Card className="mb-5">
        <CardHeader className="pb-2.5">
          <CardTitle className="text-sm">Return rate by product</CardTitle>
          <CardDescription className="text-xs">Products with the highest return rate first. Rows with low sales show counts only.</CardDescription>
        </CardHeader>
        <CardContent className="px-0 pb-0"><ProductTable rows={data.products} /></CardContent>
      </Card>

      <Card className="mb-5">
        <CardHeader className="pb-2.5">
          <CardTitle className="text-sm">Return rate by product and size</CardTitle>
          <CardDescription className="text-xs">Use this table to check sizing. A size with a high rate and a size reason may run small or large.</CardDescription>
        </CardHeader>
        <CardContent className="px-0 pb-0"><SizeTable rows={data.sizes} /></CardContent>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2.5">
            <CardTitle className="text-sm">Return reasons</CardTitle>
            <CardDescription className="text-xs">Returned units by reason code. Old returns with no code show as not classified.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 pb-0">
            {data.reasons.length === 0 ? EMPTY : (
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead><tr><th>Reason</th><th className="text-right">Returned units</th><th className="text-right">Share</th></tr></thead>
                  <tbody>
                    {data.reasons.map((r) => (
                      <tr key={r.code ?? 'unclassified'}>
                        <td>{r.label}</td>
                        <td className="text-right tabular-nums">{r.units}</td>
                        <td className="text-right tabular-nums">{rateText(r.share)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2.5">
            <CardTitle className="text-sm">Quality summary</CardTitle>
            <CardDescription className="text-xs">Damaged units from inspection, and returns marked as a quality defect, by product and manufacturer.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 pb-0">
            {data.quality.length === 0 ? EMPTY : (
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead><tr><th>Product</th><th>Manufacturer</th><th className="text-right">Returned</th><th className="text-right">Damaged</th><th className="text-right">Quality defect</th></tr></thead>
                  <tbody>
                    {data.quality.map((r) => (
                      <tr key={r.productId}>
                        <td><ProductQuickView productId={r.productId}><Link href={`/products/${r.productId}`} className="font-semibold hover:underline">{r.productName}</Link></ProductQuickView><p className="text-xs text-neutral-500">Design {r.designCode}</p></td>
                        <td className="text-xs">{r.manufacturer ?? '—'}</td>
                        <td className="text-right tabular-nums">{r.returnedUnits}</td>
                        <td className={`text-right tabular-nums ${r.damagedUnits > 0 ? 'font-semibold text-red-700' : ''}`}>{r.damagedUnits}</td>
                        <td className={`text-right tabular-nums ${r.defectUnits > 0 ? 'font-semibold text-amber-700' : ''}`}>{r.defectUnits}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
