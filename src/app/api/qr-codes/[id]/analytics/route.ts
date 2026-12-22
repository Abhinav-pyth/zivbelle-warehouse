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
      select: { scannedAt: true },
      orderBy: { scannedAt: 'asc' },
    });

    const byDay = new Map<string, number>();
    for (let i = 0; i < 14; i++) {
      const d = new Date(Date.now() - (13 - i) * 24 * 60 * 60 * 1000);
      byDay.set(d.toISOString().slice(0, 10), 0);
    }
    for (const scan of scans) {
      const key = scan.scannedAt.toISOString().slice(0, 10);
      if (byDay.has(key)) byDay.set(key, (byDay.get(key) || 0) + 1);
    }

    return NextResponse.json({
      total,
      days: [...byDay.entries()].map(([date, count]) => ({ date, count })),
    });
  } catch (error) {
    return jsonError(error);
  }
}
