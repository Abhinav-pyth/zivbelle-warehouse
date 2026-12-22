import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

type Params = { params: Promise<{ code: string }> };

export async function GET(request: Request, { params }: Params) {
  const { code } = await params;
  const record = await prisma.qrCode.findUnique({ where: { trackingCode: code } });
  if (!record || !record.isActive || !record.destinationUrl || !record.destinationUrl.startsWith('http')) {
    return NextResponse.json({ error: 'QR code not found.' }, { status: 404 });
  }
  const ua = request.headers.get('user-agent') || '';
  const device = /mobile|android|iphone|ipad/i.test(ua) ? 'mobile' : 'desktop';
  let source = 'direct';
  const referer = request.headers.get('referer');
  if (referer) {
    try { source = new URL(referer).hostname || 'direct'; } catch { source = 'direct'; }
  }
  const useVariantB = !!record.variantBUrl && record.variantBUrl.startsWith('http') && Math.random() * 100 < (record.variantBWeight || 0);
  const destination = useVariantB ? record.variantBUrl! : record.destinationUrl;
  const variant = useVariantB ? 'B' : 'A';
  await prisma.$transaction([
    prisma.qrCode.update({
      where: { id: record.id },
      data: { clickCount: { increment: 1 }, lastUsedAt: new Date() },
    }),
    prisma.qrCodeScan.create({ data: { qrCodeId: record.id, source, device, variant } }),
  ]);
  return NextResponse.redirect(destination, 302);
}
