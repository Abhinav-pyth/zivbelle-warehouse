import type { Metadata } from 'next';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/feedback';
import { SIZE_CHART } from '@/lib/size-chart';

export const metadata: Metadata = { title: 'Size Chart' };

export default function SizeChartPage() {
  return (
    <div>
      <PageHeader
        title="Size Chart"
        description="This app uses EU shoe sizes everywhere. UK size, US size and foot length are shown for reference."
      />

      <Card className="max-w-3xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>EU</th>
                <th>UK</th>
                <th>US</th>
                <th>To Fit Foot Length (cm)</th>
              </tr>
            </thead>
            <tbody>
              {SIZE_CHART.map((row) => (
                <tr key={row.eu}>
                  <td className="text-base font-bold tabular-nums text-ink">{row.eu}</td>
                  <td className="tabular-nums">{row.uk}</td>
                  <td className="tabular-nums">{row.us}</td>
                  <td className="tabular-nums">{row.footLengthCm.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <p className="mt-3 max-w-3xl text-sm text-neutral-500">
        Use the EU column when you create products, add variants, scan barcodes or read labels.
      </p>
    </div>
  );
}
