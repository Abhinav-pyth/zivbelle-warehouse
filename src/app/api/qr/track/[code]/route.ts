import { NextResponse } from 'next/server';
import { createHash } from 'crypto';
import { prisma } from '@/lib/db';

type Params = { params: Promise<{ code: string }> };

export async function GET(request: Request, { params }: Params) {
  const { code } = await params;
  const record = await prisma.qrCode.findUnique({ where: { trackingCode: code } });
  if (!record || !record.isActive || !record.destinationUrl || !record.destinationUrl.startsWith('http')) {
    return NextResponse.json({ error: 'QR code not found.' }, { status: 404 });
  }
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = forwarded || request.headers.get('x-real-ip') || '';
  const ipHash = ip ? createHash('sha256').update(ip).digest('hex') : null;
  await prisma.$transaction([
    prisma.qrCode.update({
      where: { id: record.id },
      data: { clickCount: { increment: 1 }, lastUsedAt: new Date() },
    }),
    prisma.qrCodeScan.create({
      data: {
        qrCodeId: record.id,
        userAgent: request.headers.get('user-agent')?.slice(0, 500) || null,
        referer: request.headers.get('referer')?.slice(0, 500) || null,
        ipHash,
      },
    }),
  ]);
  return NextResponse.redirect(record.destinationUrl, 302);
}
