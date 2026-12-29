import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, parseSearchParams } from '@/lib/http';
import { findVariantByCode } from '@/lib/variant-lookup';
import { parseBarcodeFormat } from '@/lib/barcode-service';
import { formatToSymbology, generateProductLabelsPdf, isLabelOrientation, renderBarcodePng, renderBarcodeSvg } from '@/lib/barcode';
import { slugSafeFileName } from '@/lib/utils';

/** GET /api/barcodes/:sku - barcode image (PNG default), SVG, PDF label, or JSON metadata with ?meta=1. */
export async function GET(request: Request, { params }: { params: Promise<{ sku: string }> }) {
  try {
    await requireApiUser(request, { permission: 'barcodes.generate' });
    const { sku } = await params;
    const code = decodeURIComponent(sku);
    const q = parseSearchParams(request.url);
    const variant = await findVariantByCode(code);
    if (!variant) throw new ApiError(404, `No variant found for "${code}".`, 'VARIANT_NOT_FOUND');
    const format = parseBarcodeFormat(q.get('symbology', q.get('format', 'CODE128')));
    const output = q.get('output', 'png').toLowerCase();
    const download = q.get('download') === '1';
    const symbology = formatToSymbology(format);

    if (q.get('meta') === '1') {
      const barcode = await prisma.barcode.findUnique({ where: { variantId_format: { variantId: variant.id, format } } });
      return Response.json({
        sku: variant.sku,
        format,
        gtin: variant.gtin,
        barcode: barcode ? { id: barcode.id, value: barcode.value, format: barcode.format, printCount: barcode.printCount, lastPrintedAt: barcode.lastPrintedAt } : null,
        encodable: format !== 'EAN13' || (variant.gtin ? true : false),
        urls: {
          png: `/api/barcodes/${encodeURIComponent(variant.sku)}?symbology=${format}&output=png`,
          svg: `/api/barcodes/${encodeURIComponent(variant.sku)}?symbology=${format}&output=svg`,
          pdf: `/api/barcodes/${encodeURIComponent(variant.sku)}?symbology=${format}&output=pdf`,
        },
      });
    }

    const disposition = (ext: string) =>
      `${download ? 'attachment' : 'inline'}; filename="${slugSafeFileName(variant.sku)}-${symbology}.${ext}"`;

    if (output === 'svg') {
      const svg = await renderBarcodeSvg(variant.barcodeValue, { symbology });
      return new Response(svg, {
        headers: { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Content-Disposition': disposition('svg'), 'Cache-Control': 'private, no-cache' },
      });
    }
    if (output === 'pdf') {
      if (format !== 'CODE128') throw new ApiError(422, 'The 50 x 25 mm / 25 x 50 mm label PDF is available for CODE128 product labels.', 'UNSUPPORTED_PDF_FORMAT');
      const orientationQuery = q.get('orientation', 'landscape');
      const orientation = isLabelOrientation(orientationQuery) ? orientationQuery : 'landscape';
      const dpiQuery = Number(q.get('dpi', '203'));
      const dpi = dpiQuery === 300 ? 300 : 203;
      const pdf = await generateProductLabelsPdf([{
        productName: variant.product.name, colour: variant.colour.name, size: variant.size.label, sku: variant.sku,
        mrp: variant.mrp === null ? null : Number(variant.mrp),
      }], { orientation, dpi });
      return new Response(Buffer.from(pdf), {
        headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': disposition('pdf') },
      });
    }
    if (output !== 'png') throw new ApiError(422, 'output must be png, svg or pdf.', 'INVALID_OUTPUT');
    const png = await renderBarcodePng(variant.barcodeValue, { symbology, scale: symbology === 'qrcode' ? 4 : 3 });
    return new Response(new Uint8Array(png), {
      headers: { 'Content-Type': 'image/png', 'Content-Disposition': disposition('png'), 'Cache-Control': 'private, no-cache' },
    });
  } catch (error) {
    if (error instanceof Error && !(error instanceof ApiError) && /EAN-13|GTIN|barcode value|Barcode value|characters/i.test(error.message)) {
      return Response.json({ error: error.message, code: 'BARCODE_ERROR' }, { status: 422 });
    }
    return jsonError(error);
  }
}
