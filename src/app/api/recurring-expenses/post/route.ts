import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { postDueRecurringExpenses } from '@/lib/accounts-extra';
import { auditSafe } from '@/lib/audit';

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const result = await postDueRecurringExpenses(user);
    await auditSafe({ userId: user.id, action: 'RECURRING_EXPENSES_POSTED', entityType: 'RECURRING_EXPENSE', details: result });
    return NextResponse.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
