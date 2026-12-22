import { prisma } from './db';

export interface VariantSearchItem {
  id: string;
  sku: string;
  sellingPrice: number;
  available: number;
  label: string;
}

export const VARIANT_SEARCH_LIMIT = 25;

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

/** Fast server-side SKU autocomplete for the order form. Returns at most 25 active variants. */
export async function searchVariants(rawQuery: string, limit = VARIANT_SEARCH_LIMIT): Promise<VariantSearchItem[]> {
  const q = String(rawQuery ?? '').trim();
  if (q.length === 0) return [];
  const max = Math.min(VARIANT_SEARCH_LIMIT, Math.max(1, Math.trunc(Number(limit) || VARIANT_SEARCH_LIMIT)));
  const escaped = escapeLike(q);
  const prefix = `${escaped}%`;
  const contains = `%${escaped}%`;

  const rows = await prisma.$queryRaw<Array<{
    id: string;
    sku: string;
    sellingPrice: number;
    available: number;
    label: string;
  }>>`
    SELECT v.id, v.sku, v."sellingPrice"::float8 AS "sellingPrice",
           (COALESCE(b."onHand", 0) - COALESCE(b."reserved", 0))::int AS available,
           p.name || ' · ' || col.name || ' / ' || sz.label AS label
    FROM "ProductVariant" v
    JOIN "Product" p ON p.id = v."productId"
    JOIN "Colour" col ON col.id = v."colourId"
    JOIN "Size" sz ON sz.id = v."sizeId"
    LEFT JOIN "InventoryBalance" b ON b."variantId" = v.id
    WHERE v."deletedAt" IS NULL AND v."isActive" = true
      AND p."deletedAt" IS NULL AND p."isActive" = true
      AND (
        v.sku ILIKE ${prefix} ESCAPE '\\'
        OR v."barcodeValue" ILIKE ${prefix} ESCAPE '\\'
        OR v.sku ILIKE ${contains} ESCAPE '\\'
        OR v."barcodeValue" ILIKE ${contains} ESCAPE '\\'
        OR p.name ILIKE ${contains} ESCAPE '\\'
      )
    ORDER BY CASE WHEN v.sku ILIKE ${prefix} ESCAPE '\\' OR v."barcodeValue" ILIKE ${prefix} ESCAPE '\\' THEN 0 ELSE 1 END,
             v.sku ASC
    LIMIT ${max}
  `;

  return rows.map((row) => ({
    id: row.id,
    sku: row.sku,
    sellingPrice: Number(row.sellingPrice),
    available: Number(row.available),
    label: row.label,
  }));
}
