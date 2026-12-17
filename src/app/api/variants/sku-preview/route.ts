import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { nextVariantSkuPreview } from '@/lib/products';

const schema = z.object({ productId: z.string().min(1), colourId: z.string().min(1), sizeId: z.string().min(1) });

export async function POST(request: Request) {
  try {
    await requireApiUser(request, { permission: 'products.read' });
    const body = schema.parse(await readJson(request));
    const sku = await nextVariantSkuPreview(body.productId, body.colourId, body.sizeId);
    return NextResponse.json({ sku, barcodeValue: sku });
  } catch (error) {
    return jsonError(error);
  }
}
