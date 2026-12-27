import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { createCodSettlement } from '@/lib/accounts-extra';
import { auditSafe } from '@/lib/audit';

const schema = z.object({
  courier: z.string().trim().min(2).max(80),
  awbNumber: z.string().trim().max(80).optional().nullable(),
  orderNumber: z.string().trim().max(80).optional().nullable(),
  collectedAmount: z.number().finite().positive().max(100_000_000),
  settledAmount: z.number().finite().min(0).max(100_000_000).optional(),
  collectedOn: z.string().trim().optional().nullable(),
  settledOn: z.string().trim().optional().nullable(),
  bankAccountId: z.string().trim().optional().nullable(),
  transactionId: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'reports.financial' });
    const { searchParams } = new URL(request.url);
    const page = Math.max(1, Number(searchParams.get('page')) || 1);
    const requestedSize = Number(searchParams.get('pageSize')) || 25;
    const pageSize = [25, 50, 100].includes(requestedSize) ? requestedSize : Math.min(100, Math.max(1, requestedSize));
    const [count, items] = await Promise.all([
      prisma.codSettlement.count(),
      prisma.codSettlement.findMany({ orderBy: { collectedOn: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    const totalPages = pageSize > 0 ? Math.ceil(count / pageSize) : 0;
    return NextResponse.json({
      items: items.map((c) => ({
        id: c.id, courier: c.courier, awbNumber: c.awbNumber, orderNumber: c.orderNumber,
        collectedAmount: Number(c.collectedAmount), settledAmount: Number(c.settledAmount),
        collectedOn: c.collectedOn.toISOString(), settledOn: c.settledOn?.toISOString() ?? null,
        bankAccountId: c.bankAccountId, transactionId: c.transactionId, notes: c.notes,
      })),
      total: count,
      page,
      pageSize,
      totalPages,
    });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const body = schema.parse(await readJson(request));
    const item = await createCodSettlement(body, user);
    await auditSafe({ userId: user.id, action: 'COD_SETTLEMENT_CREATED', entityType: 'COD_SETTLEMENT', entityId: item.id, details: { courier: body.courier, collected: body.collectedAmount } });
    return NextResponse.json({ id: item.id }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
