import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { recordPurchasePayment } from '@/lib/accounts-extra';
import { auditSafe } from '@/lib/audit';

const schema = z.object({
  amount: z.number().finite().positive().max(100_000_000),
  bankAccountId: z.string().trim().optional().nullable(),
  transactionId: z.string().trim().max(120).optional().nullable(),
  paidOn: z.string().trim().optional().nullable(),
  paidBy: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const body = schema.parse(await readJson(request));
    const expense = await recordPurchasePayment(id, body, user);
    await auditSafe({ userId: user.id, action: 'PURCHASE_PAYMENT_RECORDED', entityType: 'PURCHASE', entityId: id, details: { amount: body.amount, expenseId: expense.id } });
    return NextResponse.json({ id: expense.id }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
