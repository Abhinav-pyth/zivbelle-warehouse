import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { parseBarcodeFormat, registerBarcode } from '@/lib/barcode-service';
import { findVariantByCode } from '@/lib/variant-lookup';
import { variantInclude } from '@/lib/products';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

const schema = z.object({
  variantId: z.string().optional(),
  sku: z.string().trim().optional(),
  format: z.string().optional(),
  quantity: z.number().int().min(0).max(5000).optional(),
}).refine((d) => Boolean(d.variantId || d.sku), { message: 'Provide variantId or sku.' });

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'barcodes.generate' });
    const body = schema.parse(await readJson(request));
    const format = parseBarcodeFormat(body.format);
    const resolved = body.variantId
      ? await prisma.productVariant.findUnique({ where: { id: body.variantId }, include: variantInclude })
      : await findVariantByCode(body.sku ?? '');
    if (!resolved) throw new ApiError(404, 'Variant not found.', 'VARIANT_NOT_FOUND');
    const copies = body.quantity ?? 0;
    const barcode = await registerBarcode(prisma, resolved, format, user.id, copies);
    await auditSafe({
      userId: user.id, action: 'BARCODE_GENERATED', entityType: 'BARCODE', entityId: barcode.id,
      details: { sku: resolved.sku, format, value: barcode.value, copies },
    });
    const encodedSku = encodeURIComponent(resolved.sku);
    return NextResponse.json(serialize({
      barcode,
      variant: { id: resolved.id, sku: resolved.sku, productName: resolved.product.name, colour: resolved.colour.name, size: resolved.size.label },
      urls: {
        png: `/api/barcodes/${encodedSku}?symbology=${format.toLowerCase()}&output=png`,
        svg: `/api/barcodes/${encodedSku}?symbology=${format.toLowerCase()}&output=svg`,
        pdf: `/api/barcodes/${encodedSku}?symbology=${format.toLowerCase()}&output=pdf`,
      },
    }));
  } catch (error) {
    return jsonError(error);
  }
}
