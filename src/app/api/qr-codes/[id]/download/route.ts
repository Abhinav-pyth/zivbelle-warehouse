import { NextResponse } from 'next/server';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { generateQrPng, generateQrSvg, getQrLogoBuffer } from '@/lib/qr';

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  await requireApiUser(request, { permission: 'qr.manage' });
  const { id } = await params;
  const record = await prisma.qrCode.findUnique({ where: { id } });
  if (!record) return NextResponse.json({ error: 'QR code not found.' }, { status: 404 });

  const url = new URL(request.url);
  const format = (url.searchParams.get('format') || 'png').toLowerCase();
  const input = {
    foregroundColor: record.foregroundColor,
    backgroundColor: record.backgroundColor,
    errorCorrectionLevel: record.errorCorrectionLevel as 'L' | 'M' | 'Q' | 'H',
    size: record.size,
    logoEnabled: record.logoEnabled,
  };

  await prisma.qrCode.update({ where: { id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);

  const logo = record.logoEnabled ? await getQrLogoBuffer() : null;
  if (format === 'svg') {
    const svg = await generateQrSvg(record.payload, input, logo);
    return new NextResponse(svg, {
      headers: {
        'Content-Type': 'image/svg+xml',
        'Content-Disposition': `attachment; filename="${record.title.replace(/[^a-z0-9-_]+/gi, '-')}.svg"`,
      },
    });
  }

  const png = await generateQrPng(record.payload, input, logo);

  if (format === 'pdf') {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([320, 400]);
    const image = await pdfDoc.embedPng(png);
    const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    page.drawImage(image, { x: 40, y: 120, width: 240, height: 240 });
    page.drawText('ZIVBELLE', { x: 40, y: 375, size: 16, font });
    page.drawText(record.title, { x: 40, y: 355, size: 12, font });
    page.drawText(record.type.replace(/_/g, ' '), { x: 40, y: 338, size: 10, font });
    page.drawText('Scan to connect with us', { x: 40, y: 95, size: 10, font });
    const bytes = await pdfDoc.save();
    return new NextResponse(bytes as unknown as BodyInit, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${record.title.replace(/[^a-z0-9-_]+/gi, '-')}.pdf"`,
      },
    });
  }

  return new NextResponse(new Uint8Array(png) as unknown as BodyInit, {
    headers: {
      'Content-Type': 'image/png',
      'Content-Disposition': `attachment; filename="${record.title.replace(/[^a-z0-9-_]+/gi, '-')}.png"`,
    },
  });
}
