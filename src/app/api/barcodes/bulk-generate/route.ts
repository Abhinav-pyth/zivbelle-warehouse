import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { parseBarcodeFormat, registerBarcode } from '@/lib/barcode-service';
import { variantPublic } from '@/lib/variant-lookup';
import { serialize } from '@/lib/utils';
import { TX_OPTIONS } from '@/lib/inventory';
import { auditSafe } from '@/lib/audit';

const schema = z.object({
  format: z.string().optional(),
  items: z.array(z.object({
    variantId: z.string().optional(),
    sku: z.string().trim().optional(),
    quantity: z.number().int().min(1).max(1000).optional(),
  })).min(1).max(500),
});

/** Registers barcodes for selected variants and counts the requested label copies as printed. */
export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'barcodes.generate' });
    const body = schema.parse(await readJson(request));
    const format = parseBarcodeFormat(body.format);
    const totalCopies = body.items.reduce((s, i) => s + (i.quantity ?? 1), 0);
    if (totalCopies > 5000) throw new ApiError(422, 'A single job is limited to 5000 labels.', 'TOO_MANY_LABELS');
    const ids = body.items.map((i) => i.variantId).filter((x): x is string => Boolean(x));
    const skus = body.items.map((i) => i.sku?.toUpperCase()).filter((x): x is string => Boolean(x));
    const variants = await prisma.productVariant.findMany({
      where: { OR: [{ id: { in: ids } }, { sku: { in: skus } }, { barcodeValue: { in: body.items.map((i) => i.sku ?? '').filter(Boolean) } }], deletedAt: null },
      include: { product: { include: { category: true } }, colour: true, size: true, location: { include: { warehouse: true } }, balance: true, barcodes: true },
    });
    const byId = new Map(variants.map((v) => [v.id, v]));
    const bySku = new Map(variants.flatMap((v) => [[v.sku, v], [v.barcodeValue, v]]));
    const result = await prisma.$transaction(async (tx) => {
      const out: Record<string, unknown>[] = [];
      for (const item of body.items) {
        const v = item.variantId ? byId.get(item.variantId) : bySku.get(item.sku ?? '');
        if (!v) throw new ApiError(404, `Variant not found for ${item.sku ?? item.variantId}.`, 'VARIANT_NOT_FOUND');
        const copies = item.quantity ?? 1;
        const barcode = await registerBarcode(tx, v, format, user.id, copies);
        const pub = variantPublic(v)!;
        out.push({
          ...pub,
          quantity: copies,
          barcode: { id: barcode.id, format: barcode.format, value: barcode.value, printCount: barcode.printCount, lastPrintedAt: barcode.lastPrintedAt },
        });
      }
      return out;
    }, TX_OPTIONS);
    for (const item of result) {
      await auditSafe({
        userId: user.id, action: 'BARCODE_BULK_GENERATED', entityType: 'BARCODE', entityId: String((item.barcode as { id: string }).id),
        details: { sku: item.sku, format, copies: item.quantity },
      });
    }
    return NextResponse.json(serialize({ format, totalLabels: totalCopies, items: result }));
  } catch (error) {
    return jsonError(error);
  }
}
