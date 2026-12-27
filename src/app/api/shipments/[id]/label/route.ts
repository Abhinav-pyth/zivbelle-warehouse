import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError } from '@/lib/http';
import { auditSafe } from '@/lib/audit';
import { createFileAsset, deleteFileAsset, getFileAssetBytes } from '@/lib/file-assets';
import { slugSafeFileName } from '@/lib/utils';

const MAX_BYTES = 5 * 1024 * 1024;

/** Upload an existing courier shipping label PDF. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'shipping.upload' });
    const { id } = await params;
    const shipment = await prisma.shipment.findUnique({ where: { id }, select: { id: true, awbNumber: true, orderId: true } });
    if (!shipment) throw new ApiError(404, 'Shipment not found. Save courier and AWB details first.', 'SHIPMENT_NOT_FOUND');
    const form = await request.formData();
    const file = form.get('file');
    if (!file || typeof file === 'string') throw new ApiError(422, 'Attach the courier label PDF in the "file" field.', 'FILE_REQUIRED');
    if (file.size > MAX_BYTES) throw new ApiError(413, 'Label PDF must be 5 MB or smaller.', 'FILE_TOO_LARGE');
    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.length < 5 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new ApiError(422, 'The uploaded file is not a valid PDF.', 'INVALID_PDF');
    }
    const fileName = slugSafeFileName(file.name || `label-${shipment.awbNumber}.pdf`).slice(0, 120);
    const finalName = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`;
    const existing = await prisma.shipment.findUnique({ where: { id }, select: { labelFileAssetId: true } });
    const asset = await createFileAsset({ fileName: finalName, mimeType: 'application/pdf', data: new Uint8Array(buffer) });
    if (existing?.labelFileAssetId) await deleteFileAsset(existing.labelFileAssetId);
    await prisma.shipment.update({
      where: { id },
      data: {
        labelPdf: null,
        labelFileAssetId: asset.id,
        labelFileName: finalName,
        labelMimeType: 'application/pdf',
        labelSizeBytes: buffer.length,
        labelUploadedAt: new Date(),
        labelUploadedById: user.id,
      },
    });
    await auditSafe({
      userId: user.id, action: 'SHIPPING_LABEL_UPLOADED', entityType: 'SHIPMENT', entityId: id,
      details: { orderId: shipment.orderId, fileName, sizeBytes: buffer.length },
    });
    return NextResponse.json({ ok: true, fileName, sizeBytes: buffer.length, message: 'Shipping label PDF uploaded.' });
  } catch (error) {
    return jsonError(error);
  }
}

/** Download or print the uploaded courier PDF. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiUser(request, { permission: 'shipping.read' });
    const { id } = await params;
    const shipment = await prisma.shipment.findUnique({ where: { id }, select: { labelPdf: true, labelFileAssetId: true, labelFileName: true, labelMimeType: true, awbNumber: true } });
    if (!shipment) throw new ApiError(404, 'Shipment not found.', 'SHIPMENT_NOT_FOUND');
    let bytes: Uint8Array;
    if (shipment.labelFileAssetId) {
      const asset = await prisma.fileAsset.findUnique({ where: { id: shipment.labelFileAssetId }, select: { data: true, encoding: true, storage: true, r2Key: true } });
      if (!asset) throw new ApiError(404, 'No courier label PDF is uploaded for this shipment.', 'LABEL_NOT_UPLOADED');
      bytes = new Uint8Array(await getFileAssetBytes(asset));
    } else if (shipment.labelPdf) {
      bytes = new Uint8Array(shipment.labelPdf);
    } else {
      throw new ApiError(404, 'No courier label PDF is uploaded for this shipment.', 'LABEL_NOT_UPLOADED');
    }
    const download = new URL(request.url).searchParams.get('download') === '1';
    const filename = shipment.labelFileName || `courier-label-${slugSafeFileName(shipment.awbNumber)}.pdf`;
    return new Response(bytes as any, {
      headers: {
        'Content-Type': shipment.labelMimeType || 'application/pdf',
        'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
