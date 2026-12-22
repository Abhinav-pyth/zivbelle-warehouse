import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

type Params = { params: Promise<{ code: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { code } = await params;
  const record = await prisma.qrCode.findUnique({ where: { trackingCode: code } });
  if (!record || !record.isActive || !record.destinationUrl || !record.destinationUrl.startsWith('http')) {
    return NextResponse.json({ error: 'QR code not found.' }, { status: 404 });
  }
  await prisma.$transaction([
    prisma.qrCode.update({
      where: { id: record.id },
      data: { clickCount: { increment: 1 }, lastUsedAt: new Date() },
    }),
    prisma.qrCodeScan.create({ data: { qrCodeId: record.id } }),
  ]);
  return NextResponse.redirect(record.destinationUrl, 302);
}
