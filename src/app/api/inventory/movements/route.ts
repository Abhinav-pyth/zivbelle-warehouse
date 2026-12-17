import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError, parseSearchParams } from '@/lib/http';
import { serialize } from '@/lib/utils';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'inventory.read' });
    const q = parseSearchParams(request.url);
    const search = q.get('search').trim();
    const type = q.get('type').trim();
    const variantId = q.get('variantId').trim();
    const from = q.get('from');
    const to = q.get('to');
    const page = q.int('page', 1, 1, 100000);
    const pageSize = q.int('pageSize', 50, 1, 200);
    const where: Prisma.InventoryMovementWhereInput = {
      ...(type ? { type: { in: type.split(',').map((t) => t.trim().toUpperCase()) as never } } : {}),
      ...(variantId ? { variantId } : {}),
      ...(from || to
        ? {
            createdAt: {
              ...(from ? { gte: new Date(`${from}T00:00:00.000Z`) } : {}),
              ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { variant: { sku: { contains: search, mode: 'insensitive' } } },
              { variant: { product: { name: { contains: search, mode: 'insensitive' } } } },
              { reason: { contains: search, mode: 'insensitive' } },
              { referenceId: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, movements] = await Promise.all([
      prisma.inventoryMovement.count({ where }),
      prisma.inventoryMovement.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          variant: { select: { sku: true, product: { select: { name: true, designCode: true } }, colour: { select: { name: true } }, size: { select: { label: true } } } },
          warehouse: { select: { code: true, name: true } },
          createdBy: { select: { name: true } },
        },
      }),
    ]);
    return NextResponse.json(serialize({ items: movements, total, page, pageSize }));
  } catch (error) {
    return jsonError(error);
  }
}
