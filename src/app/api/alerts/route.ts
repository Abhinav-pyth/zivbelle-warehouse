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
      outOfStock: data.metrics.outOfStockSkus,
      lowStock: data.metrics.lowStockSkus,
      healthyStock: data.metrics.healthyStockSkus,
      reorderRequired: data.metrics.reorderRequiredSkus,
      stuckOrders: data.metrics.stuckOrdersTotal,
      pendingInspection: data.metrics.pendingInspection,
      followUpsDueToday: data.metrics.followUpsDueToday,
      total: data.metrics.outOfStockSkus + data.metrics.lowStockSkus + data.metrics.stuckOrdersTotal + data.metrics.pendingInspection + data.metrics.followUpsDueToday,
    });
  } catch (error) {
    return jsonError(error);
  }
}