import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { cancelPurchase } from '@/lib/purchases';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

const schema = z.object({
  reason: z.string().trim().min(3, 'Enter a reason to cancel the purchase.').max(300),
});

/** Cancel a received purchase: take stock out, mark it cancelled, and remove its linked expenses. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'inventory.adjust' });
    const { id } = await params;
    const body = schema.parse(await readJson(request));
    const purchase = await cancelPurchase(id, body, user);
    await auditSafe({
      userId: user.id,
      action: 'PURCHASE_CANCELLED',
      entityType: 'PURCHASE',
      entityId: id,
      details: { purchaseNumber: purchase.purchaseNumber, reason: purchase.cancelReason, items: purchase.items.length },
    });
    return NextResponse.json(serialize({ purchase, message: `Purchase ${purchase.purchaseNumber} cancelled.` }));
  } catch (error) {
    return jsonError(error);
  }
}
