import { NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson, parseSearchParams } from '@/lib/http';
import { createReturn, returnInclude } from '@/lib/commerce';
import { RETURN_REASON_CODE_VALUES } from '@/lib/returns';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

const createSchema = z.object({
  orderId: z.string().min(1),
  reason: z.string().trim().min(3).max(500).optional(),
  reasonCode: z.enum(RETURN_REASON_CODE_VALUES).optional(),
  reasonNote: z.string().trim().max(300).optional(),
  items: z.array(z.object({ orderItemId: z.string().min(1), quantity: z.number().int().min(1).max(10_000) })).min(1).max(100),
}).refine((v) => Boolean(v.reason || v.reasonCode), { message: 'Select a return reason or enter a reason.', path: ['reason'] });

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'returns.read' });
    const q = parseSearchParams(request.url);
    const status = q.get('status').trim();
    const search = q.get('search').trim();
    const where: Prisma.ReturnWhereInput = {
      ...(status ? { status: { in: status.split(',').map((s) => s.trim().toUpperCase()) as never } } : {}),
      ...(search
        ? {
            OR: [
              { returnNumber: { contains: search, mode: 'insensitive' } },
              { order: { orderNumber: { contains: search, mode: 'insensitive' } } },
              { order: { externalOrderId: { contains: search, mode: 'insensitive' } } },
              { order: { customer: { name: { contains: search, mode: 'insensitive' } } } },
              { order: { customer: { phone: { contains: search } } } },
            ],
          }
        : {}),
    };
    const page = Math.max(1, Number(q.get('page') || 1));
    const pageSize = Math.min(100, Math.max(1, Number(q.get('pageSize') || 100)));
    const [returns, total] = await Promise.all([
      prisma.return.findMany({ where, include: returnInclude, orderBy: { createdAt: 'desc' }, take: pageSize, skip: (page - 1) * pageSize }),
      prisma.return.count({ where }),
    ]);
    return NextResponse.json(serialize({ items: returns, total, page, pageSize, totalPages: Math.ceil(total / pageSize) }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'returns.create' });
    const body = createSchema.parse(await readJson(request));
    const ret = await createReturn(body, user);
    await auditSafe({
      userId: user.id, action: 'RETURN_CREATED', entityType: 'RETURN', entityId: ret.id,
      details: { returnNumber: ret.returnNumber, orderNumber: ret.order.orderNumber, reasonCode: ret.reasonCode, items: body.items },
    });
    return NextResponse.json(serialize({ return: ret }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
