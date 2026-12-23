import type { Metadata } from 'next';
import { requirePageUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState, PageHeader } from '@/components/ui/feedback';
import { formatDate } from '@/lib/utils';

export const metadata: Metadata = { title: 'Asset Library' };

export default async function AssetsPage() {
  await requirePageUser('qr.manage');
  const [qrCount, barcodeCount, recentQr] = await Promise.all([
    prisma.qrCode.count(),
    prisma.barcode.count(),
    prisma.qrCode.findMany({ orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, title: true, type: true, isActive: true, createdAt: true } }),
  ]);
  return (
    <div>
      <PageHeader
        title="Asset Library"
        description="Saved QR codes and barcodes that are ready to print or share."
      />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card>
          <CardContent className="px-4 py-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">QR codes</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{qrCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="px-4 py-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Barcodes</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{barcodeCount}</p>
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Recent QR codes</CardTitle>
        </CardHeader>
        <CardContent>
          {recentQr.length === 0 ? (
            <EmptyState title="No QR codes yet" description="Create your first QR code in QR Code Studio." />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-neutral-200">
              <table className="data-table">
                <thead>
                  <tr><th>Title</th><th>Type</th><th>Status</th><th>Created</th></tr>
                </thead>
                <tbody>
                  {recentQr.map((q) => (
                    <tr key={q.id}>
                      <td className="font-semibold text-ink">{q.title}</td>
                      <td className="text-sm">{q.type}</td>
                      <td><Badge variant={q.isActive ? 'success' : 'muted'}>{q.isActive ? 'Active' : 'Archived'}</Badge></td>
                      <td className="text-sm">{formatDate(q.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
