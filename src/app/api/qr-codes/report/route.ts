import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const auth = request.headers.get('authorization');
  const isCron = cronSecret && auth === `Bearer ${cronSecret}`;
  if (!isCron) {
    await requireApiUser(request, { permission: 'qr.manage' });
  }
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [totalCodes, activeCodes, scans, topCodes] = await Promise.all([
    prisma.qrCode.count(),
    prisma.qrCode.count({ where: { isActive: true } }),
    prisma.qrCodeScan.count({ where: { scannedAt: { gte: since } } }),
    prisma.qrCode.findMany({
      orderBy: { clickCount: 'desc' },
      take: 5,
      select: { title: true, type: true, clickCount: true, isTracked: true },
    }),
  ]);
  return NextResponse.json({
    generatedAt: new Date().toISOString(),
    totalCodes,
    activeCodes,
    scansLast7Days: scans,
    topCodes,
  });
}
