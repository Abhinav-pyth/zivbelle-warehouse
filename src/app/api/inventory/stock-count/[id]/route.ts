import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { countInclude, setStockCountItem } from '@/lib/commerce';
import { serialize } from '@/lib/utils';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiUser(request, { permission: 'inventory.read' });
    const { id } = await params;
    const count = await prisma.stockCount.findUnique({ where: { id }, include: countInclude });
    if (!count) throw new ApiError(404, 'Stock count not found.', 'COUNT_NOT_FOUND');
    return NextResponse.json(serialize({ count }));
  } catch (error) {
    return jsonError(error);
  }
}

const patchSchema = z.object({
  variantId: z.string().min(1),
  countedQty: z.number().int().min(0).max(1_000_000).nullable(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'inventory.count' });
    const { id } = await params;
    const body = patchSchema.parse(await readJson(request));
    const item = await setStockCountItem(id, body.variantId, body.countedQty);
    void user;
    return NextResponse.json(serialize({ item }));
  } catch (error) {
    return jsonError(error);
  }
}
