import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError } from '@/lib/http';

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  try {
    await requireApiUser(request, { permission: 'qr.manage' });
    const { id } = await params;
    const record = await prisma.qrCode.findUnique({ where: { id }, select: { id: true } });
    if (!record) throw new ApiError(404, 'QR code not found.', 'NOT_FOUND');

    const total = await prisma.qrCodeScan.count({ where: { qrCodeId: id } });
    const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const scans = await prisma.qrCodeScan.findMany({
      where: { qrCodeId: id, scannedAt: { gte: since } },
      select: { scannedAt: true, source: true, device: true, variant: true },
      orderBy: { scannedAt: 'asc' },
    });

    const byDay = new Map<string, number>();
    for (let i = 0; i < 14; i++) {
      const d = new Date(Date.now() - (13 - i) * 24 * 60 * 60 * 1000);
      byDay.set(d.toISOString().slice(0, 10), 0);
    }
    const sourceCounts = new Map<string, number>();
    const deviceCounts = new Map<string, number>();
    const variantCounts = new Map<string, number>();
    for (const scan of scans) {
      const key = scan.scannedAt.toISOString().slice(0, 10);
      if (byDay.has(key)) byDay.set(key, (byDay.get(key) || 0) + 1);
      const source = scan.source || 'direct';
      sourceCounts.set(source, (sourceCounts.get(source) || 0) + 1);
      const device = scan.device || 'unknown';
      deviceCounts.set(device, (deviceCounts.get(device) || 0) + 1);
      const variant = scan.variant || 'A';
      variantCounts.set(variant, (variantCounts.get(variant) || 0) + 1);
    }

    const top = (map: Map<string, number>) =>
      [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count }));

    return NextResponse.json({
      total,
      days: [...byDay.entries()].map(([date, count]) => ({ date, count })),
      sources: top(sourceCounts),
      devices: top(deviceCounts),
      variants: top(variantCounts),
    });
  } catch (error) {
    return jsonError(error);
  }
}
