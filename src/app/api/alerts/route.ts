import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { getDashboardData, parseDateRange } from '@/lib/dashboard';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiUser(request);
    const data = await getDashboardData(parseDateRange(null, null, 30));
    return NextResponse.json({
      lowStock: Array.isArray(data.lowStockItems) ? data.lowStockItems.length : 0,
      stuckOrders: Array.isArray(data.stuckOrders) ? data.stuckOrders.length : 0,
      total: (Array.isArray(data.lowStockItems) ? data.lowStockItems.length : 0) + (Array.isArray(data.stuckOrders) ? data.stuckOrders.length : 0),
    });
  } catch (error) {
    return jsonError(error);
  }
}