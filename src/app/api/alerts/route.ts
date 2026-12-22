import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { getAlertsSummary } from '@/lib/alerts';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiUser(request);
    const summary = await getAlertsSummary();
    return NextResponse.json(summary);
  } catch (error) {
    return jsonError(error);
  }
}
