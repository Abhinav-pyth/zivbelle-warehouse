import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { jsonError, readJson } from '@/lib/http';
import { requireApiUser } from '@/lib/auth';
import { auditSafe } from '@/lib/audit';

const createSchema = z.object({
  accountHolder: z.string().trim().min(2).max(200),
  bankName: z.string().trim().min(2).max(120),
  branch: z.string().trim().max(120).optional().nullable(),
  accountNumber: z.string().trim().min(4).max(40),
  ifsc: z.string().trim().min(4).max(20),
  accountType: z.string().trim().max(40).optional().nullable(),
  upiId: z.string().trim().max(120).optional().nullable(),
  openingBalance: z.number().finite().min(-100_000_000).max(100_000_000).optional(),
  notes: z.string().trim().max(500).optional().nullable(),
  isPrimary: z.boolean().optional(),
});

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'reports.financial' });
    const { searchParams } = new URL(request.url);
    const page = Math.max(1, Number(searchParams.get('page')) || 1);
    const requestedSize = Number(searchParams.get('pageSize')) || 25;
    const pageSize = [25, 50, 100].includes(requestedSize) ? requestedSize : Math.min(100, Math.max(1, requestedSize));
    const [total, items] = await Promise.all([
      prisma.bankAccount.count(),
      prisma.bankAccount.findMany({
        orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    const totalPages = pageSize > 0 ? Math.ceil(total / pageSize) : 0;
    return NextResponse.json({ items, total, page, pageSize, totalPages });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const body = createSchema.parse(await readJson(request));
    const item = await prisma.bankAccount.create({
      data: {
        accountHolder: body.accountHolder,
        bankName: body.bankName,
        branch: body.branch ?? null,
        accountNumber: body.accountNumber,
        ifsc: body.ifsc,
        accountType: body.accountType ?? 'Current',
        upiId: body.upiId ?? null,
        openingBalance: body.openingBalance ?? 0,
        notes: body.notes ?? null,
        isPrimary: body.isPrimary ?? false,
      },
    });
    await auditSafe({ userId: user.id, action: 'BANK_ACCOUNT_CREATED', entityType: 'BANK_ACCOUNT', entityId: item.id, details: { bankName: item.bankName } });
    return NextResponse.json({ id: item.id }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}