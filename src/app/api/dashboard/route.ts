import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { jsonError, parseSearchParams } from '@/lib/http';
import { getDashboardData, parseDateRange } from '@/lib/dashboard';

export async function GET(request: Request) {
  try {
    const user = await requireApiUser(request);
    const q = parseSearchParams(request.url);
    const range = parseDateRange(q.get('from'), q.get('to'), 30);
    const includeFinancial = can(user.role, 'reports.financial');
    const data = await getDashboardData(range, includeFinancial);
    return NextResponse.json(data);
  } catch (error) {
    return jsonError(error);
  }
}
