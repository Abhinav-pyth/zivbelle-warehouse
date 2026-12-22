import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { buildPayload, generateQrPng, getQrLogoBuffer, normalizeQrInput } from '@/lib/qr';

export async function POST(request: Request) {
  await requireApiUser(request, { permission: 'qr.manage' });
  const body = await request.json().catch(() => ({}));
  try {
    const input = normalizeQrInput(body);
    const payload = input.isTracked ? 'https://example.com/track/preview' : buildPayload(input);
    const logo = input.logoEnabled ? await getQrLogoBuffer() : null;
    const png = await generateQrPng(payload, input, logo);
    return new NextResponse(new Uint8Array(png) as unknown as BodyInit, { headers: { 'Content-Type': 'image/png' } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Invalid QR data.' }, { status: 400 });
  }
}
