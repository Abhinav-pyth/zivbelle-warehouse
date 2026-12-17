import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { findVariantByCode, variantPublic } from '@/lib/variant-lookup';
import { serialize } from '@/lib/utils';

const schema = z.object({ code: z.string().trim().min(1).max(100) });

/** POST /api/scanner/lookup - identify a product variant by SKU, internal barcode, GTIN or generated barcode value. */
export async function POST(request: Request) {
  try {
    await requireApiUser(request, { permission: 'products.read' });
    const body = schema.parse(await readJson(request));
    const variant = await findVariantByCode(body.code);
    if (!variant) throw new ApiError(404, `No product found for "${body.code}". Check the label or enter the SKU manually.`, 'NOT_FOUND');
    return NextResponse.json(serialize({ variant: variantPublic(variant) }));
  } catch (error) {
    return jsonError(error);
  }
}
