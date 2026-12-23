import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { buildPayload, normalizeQrInput } from '@/lib/qr';

type Params = { params: Promise<{ id: string }> };

function parseWhatsApp(source: string) {
  try {
    const url = new URL(source);
    return {
      phone: (url.pathname.split('/').filter(Boolean).pop() || '').replace(/[^\d]/g, ''),
      message: url.searchParams.get('text') || '',
    };
  } catch {
    return { phone: '', message: '' };
  }
}

function parseVCard(source: string) {
  const lines = source.split(/\r?\n/);
  const get = (prefix: string) => lines.find((line) => line.startsWith(prefix))?.slice(prefix.length) || '';
  const fn = get('FN:');
  const nameParts = fn.split(' ');
  const n = get('N:').split(';');
  return {
    firstName: nameParts[0] || n[1] || '',
    lastName: nameParts.slice(1).join(' ') || n[0] || '',
    phone: get('TEL:'),
    email: get('EMAIL:'),
    organization: get('ORG:'),
    website: get('URL:'),
  };
}

export async function GET(request: Request, { params }: Params) {
  await requireApiUser(request, { permission: 'qr.manage' });
  const { id } = await params;
  const item = await prisma.qrCode.findUnique({ where: { id }, include: { createdBy: { select: { name: true, email: true } } } });
  if (!item) return NextResponse.json({ error: 'QR code not found.' }, { status: 404 });
  return NextResponse.json({ item });
}

export async function PATCH(request: Request, { params }: Params) {
  try {
    await requireApiUser(request, { permission: 'qr.manage' });
    const { id } = await params;
    const existing = await prisma.qrCode.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: 'QR code not found.' }, { status: 404 });

    const body = await request.json().catch(() => ({}));

    const source = body.destinationUrl ?? existing.destinationUrl ?? existing.payload;
    const whatsApp = existing.type === 'WHATSAPP' ? parseWhatsApp(source) : { phone: '', message: '' };
    const vCard = existing.type === 'VCARD' ? parseVCard(source) : undefined;

    const trackingCode = body.isTracked === false
      ? null
      : (existing.trackingCode ?? ((body.isTracked || existing.isTracked) ? crypto.randomUUID().replace(/-/g, '') : null));

    const merged = {
      title: body.title ?? existing.title,
      type: body.type ?? existing.type,
      category: body.category ?? existing.category ?? '',
      description: body.description ?? existing.description ?? '',
      destinationUrl: body.destinationUrl ?? existing.destinationUrl ?? (existing.type !== 'VCARD' ? existing.payload : ''),
      whatsappPhone: body.whatsappPhone ?? whatsApp.phone,
      whatsappMessage: body.whatsappMessage ?? whatsApp.message,
      vcard: body.vcard ?? vCard,
      foregroundColor: body.foregroundColor ?? existing.foregroundColor,
      backgroundColor: body.backgroundColor ?? existing.backgroundColor,
      errorCorrectionLevel: body.errorCorrectionLevel ?? existing.errorCorrectionLevel,
      size: body.size ?? existing.size,
      logoEnabled: body.logoEnabled ?? existing.logoEnabled,
      isTracked: body.isTracked ?? existing.isTracked,
    };

    const input = normalizeQrInput(merged);
    const originalPayload = buildPayload(input);
    const origin = new URL(request.url).origin;
    const payload = input.isTracked && trackingCode
      ? `${origin}/api/qr/track/${trackingCode}`
      : originalPayload;

    const updated = await prisma.qrCode.update({
      where: { id },
      data: {
        title: input.title,
        type: input.type,
        category: input.category ?? null,
        payload,
        destinationUrl: input.isTracked ? originalPayload : null,
        description: input.description ?? null,
        foregroundColor: input.foregroundColor,
        backgroundColor: input.backgroundColor,
        errorCorrectionLevel: input.errorCorrectionLevel,
        size: input.size,
        logoEnabled: input.logoEnabled,
        isActive: body.isActive ?? existing.isActive,
        isTracked: input.isTracked,
        isShared: body.isShared ?? existing.isShared,
        approvalStatus: body.approvalStatus ?? existing.approvalStatus,
        variantBUrl: body.variantBUrl ?? existing.variantBUrl,
        variantBWeight: body.variantBWeight ?? existing.variantBWeight,
        language: body.language ?? existing.language,
        trackingCode,
      },
    });

    return NextResponse.json({ item: updated, payload });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, { params }: Params) {
  await requireApiUser(request, { permission: 'qr.manage' });
  const { id } = await params;
  const existing = await prisma.qrCode.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: 'QR code not found.' }, { status: 404 });
  await prisma.qrCode.update({ where: { id }, data: { isActive: false } });
  return NextResponse.json({ ok: true });
}