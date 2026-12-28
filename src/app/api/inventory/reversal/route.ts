import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { reverseMovement, TX_OPTIONS } from '@/lib/inventory';
import { auditSafe } from '@/lib/audit';

const schema = z.object({
  movementId: z.string().min(1, 'movementId is required.'),
  reason: z.string().trim().min(3, 'Enter a reason for the reversal.').max(300),
  notes: z.string().trim().max(1000).nullable().optional(),
  idempotencyKey: z.string().trim().max(150).nullable().optional(),
});

/** Reverse an immutable ledger entry by writing an opposite movement. Administrator only. */
export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'inventory.adjust', roles: ['ADMIN', 'WAREHOUSE_MANAGER'] });
    const body = schema.parse(await readJson(request));
    const result = await prisma.$transaction(async (tx) => {
      return reverseMovement(tx, {
        originalMovementId: body.movementId,
        reason: body.reason,
        createdById: user.id,
        notes: body.notes ?? null,
        idempotencyKey: body.idempotencyKey ?? null,
      });
    }, TX_OPTIONS);
    await auditSafe({
      userId: user.id,
      action: 'INVENTORY_MOVEMENT_REVERSED',
      entityType: 'INVENTORY_MOVEMENT',
      entityId: body.movementId,
      details: { reversalMovementId: result.movement.id, duplicate: result.duplicate },
    });
    return NextResponse.json({ movement: result.movement, duplicate: result.duplicate }, { status: result.duplicate ? 200 : 201 });
  } catch (error) {
    return jsonError(error);
  }
}