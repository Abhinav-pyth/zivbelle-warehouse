import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { EXPENSE_CATEGORIES } from '@/lib/account-math';
import { createRecurringExpense } from '@/lib/accounts-extra';
import { auditSafe } from '@/lib/audit';

const schema = z.object({
  category: z.enum(EXPENSE_CATEGORIES),
  description: z.string().trim().min(2).max(200),
  amount: z.number().finite().positive().max(100_000_000),
  bankAccountId: z.string().trim().optional().nullable(),
  paidBy: z.string().trim().max(120).optional().nullable(),
  dayOfMonth: z.number().int().min(1).max(28),
  notes: z.string().trim().max(500).optional().nullable(),
});

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'reports.financial' });
    const items = await prisma.recurringExpense.findMany({ orderBy: [{ isActive: 'desc' }, { nextRunOn: 'asc' }] });
    return NextResponse.json({
      items: items.map((r) => ({
        id: r.id, category: r.category, description: r.description, amount: Number(r.amount),
        bankAccountId: r.bankAccountId, paidBy: r.paidBy, dayOfMonth: r.dayOfMonth,
        nextRunOn: r.nextRunOn.toISOString(), lastRunOn: r.lastRunOn?.toISOString() ?? null, isActive: r.isActive, notes: r.notes,
      })),
    });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const body = schema.parse(await readJson(request));
    const item = await createRecurringExpense(body, user);
    await auditSafe({ userId: user.id, action: 'RECURRING_EXPENSE_CREATED', entityType: 'RECURRING_EXPENSE', entityId: item.id, details: { description: body.description, amount: body.amount } });
    return NextResponse.json({ id: item.id }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
