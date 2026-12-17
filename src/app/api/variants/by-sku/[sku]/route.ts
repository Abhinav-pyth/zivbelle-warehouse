import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError } from '@/lib/http';
import { findVariantByCode, variantPublic } from '@/lib/variant-lookup';

export async function GET(request: Request, { params }: { params: Promise<{ sku: string }> }) {
  try {
    await requireApiUser(request, { permission: 'products.read' });
    const { sku } = await params;
    const variant = await findVariantByCode(decodeURIComponent(sku));
    if (!variant) throw new ApiError(404, `No variant found for SKU or barcode "${sku}".`, 'VARIANT_NOT_FOUND');
    return NextResponse.json({ variant: variantPublic(variant) });
  } catch (error) {
    return jsonError(error);
  }
}
