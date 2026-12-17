import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError } from '@/lib/http';
import { auditSafe } from '@/lib/audit';

const MODELS: Record<string, string> = {
  EXPENSE: 'expense',
  INVESTMENT: 'investment',
  ORDER_MONEY: 'orderMoney',
  BANK_TRANSFER: 'bankTransfer',
};

/** Re-create a deleted money record from the snapshot saved in its delete audit log. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const { id } = await params;
    const log = await prisma.auditLog.findUnique({ where: { id } });
    if (!log) throw new ApiError(404, 'Audit entry not found.', 'NOT_FOUND');
    const model = MODELS[log.entityType];
    if (!model || !log.action.endsWith('_DELETED')) {
      throw new ApiError(422, 'Only deleted money records can be restored.', 'NOT_RESTORABLE');
    }
    const details = (log.details ?? {}) as { snapshot?: Record<string, unknown> };
    const snapshot = details.snapshot;
    if (!snapshot || typeof snapshot !== 'object' || !snapshot.id) {
      throw new ApiError(422, 'This audit entry has no saved record to restore.', 'NO_SNAPSHOT');
    }
    const db = prisma as unknown as Record<string, {
      findUnique: (args: unknown) => Promise<unknown>;
      create: (args: unknown) => Promise<{ id: string }>;
    }>;
    const existing = await db[model].findUnique({ where: { id: snapshot.id } });
    if (existing) throw new ApiError(409, 'This record already exists. It does not need a restore.', 'ALREADY_EXISTS');
    try {
      const created = await db[model].create({ data: snapshot });
      await auditSafe({ userId: user.id, action: `${log.entityType}_RESTORED`, entityType: log.entityType, entityId: created.id, details: { fromAuditLogId: log.id } });
      return NextResponse.json({ id: created.id });
    } catch (e) {
      throw new ApiError(409, `The record could not be restored. A linked record may be missing. ${String((e as Error).message).split('\n').pop() ?? ''}`.trim(), 'RESTORE_FAILED');
    }
  } catch (error) {
    return jsonError(error);
  }
}
