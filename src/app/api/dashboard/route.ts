import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError, parseSearchParams } from '@/lib/http';
import { getDashboardData, parseDateRange } from '@/lib/dashboard';

export async function GET(request: Request) {
  try {
    await requireApiUser(request);
    const q = parseSearchParams(request.url);
    const range = parseDateRange(q.get('from'), q.get('to'), 30);
    const data = await getDashboardData(range);
    return NextResponse.json(data);
  } catch (error) {
    return jsonError(error);
  }
}
