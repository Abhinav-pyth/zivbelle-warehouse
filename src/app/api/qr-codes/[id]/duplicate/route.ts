import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const user = await requireApiUser(request, { permission: 'qr.manage' });
  const { id } = await params;
  const existing = await prisma.qrCode.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: 'QR code not found.' }, { status: 404 });

  const trackingCode = existing.isTracked ? crypto.randomUUID().replace(/-/g, '') : null;
  const origin = new URL(request.url).origin;
  const payload = existing.isTracked && trackingCode
    ? `${origin}/api/qr/track/${trackingCode}`
    : existing.payload;

  const copy = await prisma.qrCode.create({
    data: {
      title: `${existing.title} (copy)`,
      type: existing.type,
      category: existing.category,
      payload,
      destinationUrl: existing.destinationUrl,
      description: existing.description,
      foregroundColor: existing.foregroundColor,
      backgroundColor: existing.backgroundColor,
      errorCorrectionLevel: existing.errorCorrectionLevel,
      size: existing.size,
      logoEnabled: existing.logoEnabled,
      isActive: true,
      isTracked: existing.isTracked,
      isShared: false,
      trackingCode,
      createdById: user.id,
    },
  });

  return NextResponse.json({ item: copy }, { status: 201 });
}