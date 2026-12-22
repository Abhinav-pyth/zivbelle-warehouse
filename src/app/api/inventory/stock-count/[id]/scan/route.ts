import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { scanStockCount } from '@/lib/commerce';
import { serialize } from '@/lib/utils';

const schema = z.object({ sku: z.string().trim().min(1).max(100), quantity: z.number().int().min(1).max(10000).optional(), idempotencyKey: z.string().trim().max(150).optional() });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'inventory.count' });
    const { id } = await params;
    const body = schema.parse(await readJson(request));
    const result = await scanStockCount(id, body.sku, user, body.quantity ?? 1, body.idempotencyKey);
    return NextResponse.json(serialize({ message: `Counted ${result.variant.sku}: ${result.item.countedQty ?? 0} (system ${result.systemQty}).`, ...result }));
  } catch (error) {
    return jsonError(error);
  }
}
