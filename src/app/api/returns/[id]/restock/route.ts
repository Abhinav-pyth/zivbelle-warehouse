import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { processReturn } from '@/lib/commerce';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

/** Manager/Admin approval: RESALABLE items are added back to stock, DAMAGED/REJECTED items are not. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'returns.restock' });
    const { id } = await params;
    const ret = await processReturn(id, user);
    await auditSafe({
      userId: user.id, action: 'RETURN_APPROVED', entityType: 'RETURN', entityId: id,
      details: { returnNumber: ret.returnNumber, status: ret.status },
    });
    const message = ret.status === 'RESTOCKED'
      ? `Return ${ret.returnNumber} approved. Resalable items were restocked.`
      : ret.status === 'DAMAGED'
        ? `Return ${ret.returnNumber} closed as damaged. No stock was added.`
        : `Return ${ret.returnNumber} closed as rejected. No stock was added.`;
    return NextResponse.json(serialize({ return: ret, message }));
  } catch (error) {
    return jsonError(error);
  }
}
