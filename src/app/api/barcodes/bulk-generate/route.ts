import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { parseBarcodeFormat, registerBarcode } from '@/lib/barcode-service';
import { variantPublic } from '@/lib/variant-lookup';
import { serialize } from '@/lib/utils';
import { audit } from '@/lib/audit';
import { recordBarcodeJob, recordError } from '@/lib/monitoring';

const BATCH_SIZE = 25;

const schema = z.object({
  format: z.string().optional(),
  items: z.array(z.object({
    variantId: z.string().optional(),
    sku: z.string().trim().optional(),
    quantity: z.number().int().min(1).max(1000).optional(),
  })).min(1).max(500),
});

export async function POST(request: Request) {
      const requestId = crypto.randomUUID();
    const jobStartedAt = Date.now();
    try {
    const user = await requireApiUser(request, { permission: 'barcodes.generate' });
    const body = schema.parse(await readJson(request));
    const format = parseBarcodeFormat(body.format);
    const totalCopies = body.items.reduce((s, i) => s + (i.quantity ?? 1), 0);
    if (totalCopies > 5000) throw new ApiError(422, 'A single job is limited to 5000 labels.', 'TOO_MANY_LABELS');

    const ids = body.items.map((i) => i.variantId).filter((x): x is string => Boolean(x));
    const skus = body.items.map((i) => i.sku?.toUpperCase()).filter((x): x is string => Boolean(x));
    const variants = await prisma.productVariant.findMany({
      where: {
        OR: [{ id: { in: ids } }, { sku: { in: skus } }, { barcodeValue: { in: body.items.map((i) => i.sku ?? '').filter(Boolean) } }],
        deletedAt: null,
        isActive: true,
        product: { deletedAt: null, isActive: true },
      },
      include: { product: { include: { category: true } }, colour: true, size: true, location: { include: { warehouse: true } }, balance: true, barcodes: true, preferredSupplier: true },
    });
    const byId = new Map(variants.map((v) => [v.id, v]));
    const bySku = new Map(variants.flatMap((v) => [[v.sku, v], [v.barcodeValue, v]]));

    const results: Array<Record<string, unknown>> = [];
    let successful = 0;
    let failed = 0;

    // Process in fixed-size batches; each variant is registered in its own transaction.
    for (let offset = 0; offset < body.items.length; offset += BATCH_SIZE) {
      const batch = body.items.slice(offset, offset + BATCH_SIZE);
      for (const item of batch) {
        const variant = item.variantId ? byId.get(item.variantId) : bySku.get(item.sku ?? '');
        const copies = item.quantity ?? 1;
        if (!variant) {
          failed += 1;
          results.push({ variantId: item.variantId ?? item.sku, sku: item.sku, quantity: copies, success: false, error: 'Variant not found.' });
          continue;
        }
        try {
          // D1 does not support interactive transactions. registerBarcode is safe to
          // call directly: it is idempotent per variant and format and checks for clashes.
          const barcode = await registerBarcode(prisma, variant, format, user.id);
          successful += 1;
          const pub = variantPublic(variant)!;
          results.push({
            ...pub,
            variantId: variant.id,
            quantity: copies,
            success: true,
            barcode: { id: barcode.id, format: barcode.format, value: barcode.value, printCount: barcode.printCount, lastPrintedAt: barcode.lastPrintedAt },
          });
          await audit(prisma, {
            userId: user.id, action: 'BARCODE_BULK_GENERATED', entityType: 'BARCODE', entityId: barcode.id,
            details: { requestId, sku: variant.sku, format, copies },
          });
        } catch (error) {
          failed += 1;
          console.error('barcode bulk registration failed', { requestId, variantId: variant.id, sku: variant.sku, error: error instanceof Error ? error.message : String(error) });
          results.push({
            variantId: variant.id,
            sku: variant.sku,
            quantity: copies,
            success: false,
            error: error instanceof Error ? error.message : 'Registration failed.',
          });
        }
      }
    }

    recordBarcodeJob({ successful, failed, total: body.items.length, durationMs: Date.now() - jobStartedAt });
    return NextResponse.json(serialize({
      requestId,
      format,
      totalLabels: totalCopies,
      successful,
      failed,
      items: results,
    }));
  } catch (error) {
    console.error('barcode bulk request failed', { requestId, error: error instanceof Error ? error.message : String(error) });
    recordError(error, { source: 'barcode_bulk', requestId });
    return jsonError(error);
  }
}