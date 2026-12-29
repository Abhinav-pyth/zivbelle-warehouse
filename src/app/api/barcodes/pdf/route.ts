import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { generateProductLabelsPdf, type ProductLabelData } from '@/lib/barcode';
import { variantInclude } from '@/lib/products';

export const maxDuration = 60;

const schema = z.object({
  items: z.array(z.object({
    variantId: z.string().optional(),
    sku: z.string().trim().optional(),
    quantity: z.number().int().min(1).max(1000),
  })).min(1).max(500),
  dpi: z.union([z.literal(203), z.literal(300)]).optional(),
  orientation: z.enum(['landscape', 'portrait']).optional(),
});

/** Printable 50 mm x 25 mm CODE128 product labels as a PDF, one page per label. */
export async function POST(request: Request) {
  try {
    await requireApiUser(request, { permission: 'barcodes.generate' });
    const body = schema.parse(await readJson(request));
    const total = body.items.reduce((s, i) => s + i.quantity, 0);
    if (total > 2000) throw new ApiError(422, 'A PDF job is limited to 2000 labels.', 'TOO_MANY_LABELS');
    const ids = body.items.map((i) => i.variantId).filter((x): x is string => Boolean(x));
    const skus = body.items.map((i) => i.sku?.toUpperCase()).filter((x): x is string => Boolean(x));
    const variants = await prisma.productVariant.findMany({
      where: { OR: [{ id: { in: ids } }, { sku: { in: skus } }], deletedAt: null },
      include: variantInclude,
    });
    const byId = new Map(variants.map((v) => [v.id, v]));
    const bySku = new Map(variants.map((v) => [v.sku, v]));
    const labels: ProductLabelData[] = [];
    for (const item of body.items) {
      const v = item.variantId ? byId.get(item.variantId) : bySku.get(item.sku?.toUpperCase() ?? '');
      if (!v) throw new ApiError(404, `Variant not found for ${item.sku ?? item.variantId}.`, 'VARIANT_NOT_FOUND');
      for (let i = 0; i < item.quantity; i += 1) {
        labels.push({ productName: v.product.name, colour: v.colour.name, size: v.size.label, sku: v.sku, mrp: Number(v.mrp ?? v.product.mrp) });
      }
    }
    const orientation = body.orientation === 'portrait' ? 'portrait' : 'landscape';
    const pdf = await generateProductLabelsPdf(labels, { dpi: body.dpi, orientation });
    const size = orientation === 'portrait' ? '25x50' : '50x25';
    return new Response(Buffer.from(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="zivbelle-product-labels-${size}mm-${orientation}.pdf"`,
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
