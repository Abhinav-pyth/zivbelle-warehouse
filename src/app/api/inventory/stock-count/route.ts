import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { createStockCount } from '@/lib/commerce';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

const schema = z.object({
  warehouseId: z.string().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'inventory.read' });
    const counts = await prisma.stockCount.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        warehouse: { select: { name: true, code: true } },
        createdBy: { select: { name: true } },
        approvedBy: { select: { name: true } },
        _count: { select: { items: true } },
      },
    });
    return NextResponse.json(serialize({ items: counts }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'inventory.count' });
    const body = schema.parse(await readJson(request));
    const count = await createStockCount(body, user);
    await auditSafe({ userId: user.id, action: 'STOCK_COUNT_CREATED', entityType: 'STOCK_COUNT', entityId: count.id, details: { countNumber: count.countNumber, items: count.items.length } });
    return NextResponse.json(serialize({ count }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
