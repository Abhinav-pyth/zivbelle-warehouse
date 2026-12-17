import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { approveStockCount } from '@/lib/commerce';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'inventory.count.approve', roles: ['ADMIN'] });
    const { id } = await params;
    const result = await approveStockCount(id, user);
    await auditSafe({
      userId: user.id, action: 'STOCK_COUNT_APPROVED', entityType: 'STOCK_COUNT', entityId: id,
      details: { countNumber: result.count.countNumber, adjustedSkus: result.adjusted },
    });
    return NextResponse.json(serialize({
      count: result.count,
      adjusted: result.adjusted,
      message: result.adjusted > 0 ? `Stock count approved. ${result.adjusted} SKU(s) adjusted.` : 'Stock count approved. No discrepancies found.',
    }));
  } catch (error) {
    return jsonError(error);
  }
}
