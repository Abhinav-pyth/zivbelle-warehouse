import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { submitStockCount } from '@/lib/commerce';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'inventory.count' });
    const { id } = await params;
    const count = await submitStockCount(id);
    await auditSafe({ userId: user.id, action: 'STOCK_COUNT_SUBMITTED', entityType: 'STOCK_COUNT', entityId: id, details: { countNumber: count.countNumber } });
    return NextResponse.json(serialize({ count, message: 'Stock count submitted for administrator approval.' }));
  } catch (error) {
    return jsonError(error);
  }
}
