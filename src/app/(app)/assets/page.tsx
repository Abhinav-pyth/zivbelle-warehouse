import { requirePageUser } from '@/lib/auth';
import { prisma } from '@/lib/db';

export default async function AssetsPage() {
  await requirePageUser('qr.manage');
  const [qrCount, barcodeCount, recentQr] = await Promise.all([
    prisma.qrCode.count(),
    prisma.barcode.count(),
    prisma.qrCode.findMany({ orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, title: true, type: true, isActive: true, createdAt: true } }),
  ]);
  return (
    <div className="space-y-6 p-6">
      <h1 className="text-2xl font-semibold">Asset library</h1>
      <div className="grid grid-cols-2 gap-4">
        <div className="rounded-xl border p-4"><p className="text-sm text-neutral-500">QR codes</p><p className="text-3xl font-bold">{qrCount}</p></div>
        <div className="rounded-xl border p-4"><p className="text-sm text-neutral-500">Barcodes</p><p className="text-3xl font-bold">{barcodeCount}</p></div>
      </div>
      <div className="rounded-xl border p-4">
        <h2 className="mb-2 font-semibold">Recent QR codes</h2>
        <ul className="space-y-1 text-sm">
          {recentQr.map((q) => <li key={q.id}>{q.title} ({q.type}) {q.isActive ? '' : '(archived)'}</li>)}
        </ul>
      </div>
    </div>
  );
}
