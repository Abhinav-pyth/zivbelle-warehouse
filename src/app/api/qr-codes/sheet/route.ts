import { NextResponse } from 'next/server';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { generateQrPng, getQrLogoBuffer } from '@/lib/qr';

export async function POST(request: Request) {
  await requireApiUser(request, { permission: 'qr.manage' });
  const body = await request.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body.ids) ? body.ids : [];
  if (ids.length === 0) return NextResponse.json({ error: 'Select at least one QR code.' }, { status: 400 });

  const records = await prisma.qrCode.findMany({ where: { id: { in: ids }, isActive: true } });
  if (records.length === 0) return NextResponse.json({ error: 'No QR codes found.' }, { status: 404 });

  const logo = records.some((r) => r.logoEnabled) ? await getQrLogoBuffer() : null;
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const margin = 40;
  const cellSize = 150;
  const cols = 3;
  const rows = 4;
  const perPage = cols * rows;

  let page = pdfDoc.addPage([pageWidth, pageHeight]);

  for (let i = 0; i < records.length; i += 1) {
    if (i > 0 && i % perPage === 0) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
    }
    const record = records[i];
    const png = await generateQrPng(record.payload, {
      foregroundColor: record.foregroundColor,
      backgroundColor: record.backgroundColor,
      errorCorrectionLevel: record.errorCorrectionLevel as 'L' | 'M' | 'Q' | 'H',
      size: record.size,
      logoEnabled: record.logoEnabled,
    }, logo);
    const image = await pdfDoc.embedPng(png);
    const pos = i % perPage;
    const col = pos % cols;
    const row = Math.floor(pos / cols);
    const x = margin + col * (cellSize + 20);
    const y = pageHeight - margin - (row + 1) * (cellSize + 40) + 20;
    page.drawImage(image, { x, y, width: cellSize, height: cellSize });
    page.drawText(record.title, { x, y: y - 14, size: 9, font });
    page.drawText(record.type.replace(/_/g, ' '), { x, y: y - 26, size: 8, font });
  }

  const bytes = await pdfDoc.save();
  return new NextResponse(bytes as unknown as BodyInit, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="zivbelle-qr-sheet.pdf"',
    },
  });
}
