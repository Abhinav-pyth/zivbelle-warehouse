import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { applyMovement, TX_OPTIONS } from '@/lib/inventory';
import { findVariantByCode } from '@/lib/variant-lookup';
import { variantInclude } from '@/lib/products';
import { auditSafe } from '@/lib/audit';

const schema = z.object({
  variantId: z.string().optional(),
  sku: z.string().trim().optional(),
  quantity: z.number().int().min(1, 'Quantity must be at least 1.'),
  action: z.enum(['HOLD', 'RELEASE']),
  reason: z.string().trim().min(3, 'Enter a reason.').max(300),
  notes: z.string().trim().max(1000).nullable().optional(),
  idempotencyKey: z.string().trim().max(150).nullable().optional(),
}).refine((d) => Boolean(d.variantId || d.sku), { message: 'Provide variantId or sku.' });

/** Move units between sellable stock and quality-hold. Warehouse manager or admin. */
export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'inventory.adjust', roles: ['ADMIN', 'WAREHOUSE_MANAGER'] });
    const body = schema.parse(await readJson(request));
    const variant = body.variantId
      ? await prisma.productVariant.findUnique({ where: { id: body.variantId }, include: variantInclude })
      : await findVariantByCode(body.sku ?? '');
    if (!variant) throw new ApiError(404, 'Product variant not found.', 'VARIANT_NOT_FOUND');
    const type = body.action === 'HOLD' ? 'QUALITY_HOLD' : 'QUALITY_RELEASED';
    // HOLD: on-hand decreases, quality-hold increases => onHandDelta negative.
    // RELEASE: on-hand increases, quality-hold decreases => onHandDelta positive.
    const onHandDelta = body.action === 'HOLD' ? -body.quantity : body.quantity;
    const result = await prisma.$transaction(async (tx) => {
      const out = await applyMovement(tx, {
        variantId: variant.id,
        type,
        onHandDelta,
        reason: body.reason,
        referenceType: 'QUALITY',
        referenceId: variant.id,
        notes: body.notes ?? null,
        createdById: user.id,
        idempotencyKey: body.idempotencyKey ?? null,
      });
      return out;
    }, TX_OPTIONS);
    if (result.duplicate) {
      return NextResponse.json({ duplicate: true, movement: result.movement }, { status: 200 });
    }
    await auditSafe({
      userId: user.id,
      action: body.action === 'HOLD' ? 'QUALITY_HOLD' : 'QUALITY_RELEASED',
      entityType: 'PRODUCT_VARIANT',
      entityId: variant.id,
      details: { quantity: body.quantity, movementId: result.movement.id },
    });
    return NextResponse.json({ movement: result.movement, balance: result.balance }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}