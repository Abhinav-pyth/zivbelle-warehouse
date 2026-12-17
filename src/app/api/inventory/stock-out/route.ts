import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson, clientIp } from '@/lib/http';
import { applyMovement, TX_OPTIONS } from '@/lib/inventory';
import { findVariantByCode, variantPublic } from '@/lib/variant-lookup';
import { variantInclude } from '@/lib/products';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

const schema = z.object({
  variantId: z.string().optional(),
  sku: z.string().trim().optional(),
  quantity: z.number().int().min(1).max(1_000_000),
  reason: z.string().trim().min(3, 'Enter a reason for stock out.').max(300),
  reference: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  allowNegative: z.boolean().optional(),
  idempotencyKey: z.string().trim().max(150).nullable().optional(),
}).refine((d) => Boolean(d.variantId || d.sku), { message: 'Provide variantId or sku.' });

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'inventory.stockout' });
    const body = schema.parse(await readJson(request));
    const variant = body.variantId
      ? await prisma.productVariant.findUnique({ where: { id: body.variantId }, include: variantInclude })
      : await findVariantByCode(body.sku ?? '');
    if (!variant) throw new ApiError(404, 'Product variant not found.', 'VARIANT_NOT_FOUND');
    const result = await prisma.$transaction(async (tx) => {
      const out = await applyMovement(tx, {
        variantId: variant.id,
        type: 'STOCK_OUT',
        onHandDelta: -body.quantity,
        reason: body.reason.trim(),
        referenceType: 'STOCK_OUT',
        referenceId: body.reference?.trim() || null,
        notes: body.notes?.trim() || null,
        createdById: user.id,
        idempotencyKey: body.idempotencyKey || null,
        allowNegative: Boolean(body.allowNegative),
        actorRole: user.role,
      });
      if (out.duplicate) throw new ApiError(409, 'This stock-out request was already processed (duplicate idempotency key).', 'DUPLICATE_REQUEST');
      return out;
    }, TX_OPTIONS);
    const fresh = await prisma.productVariant.findUniqueOrThrow({ where: { id: variant.id }, include: variantInclude });
    await auditSafe({
      userId: user.id, action: 'STOCK_OUT', entityType: 'INVENTORY', entityId: variant.id, ipAddress: clientIp(request),
      details: { sku: variant.sku, quantity: body.quantity, reason: body.reason, allowNegative: Boolean(body.allowNegative), movementId: result.movement.id },
    });
    return NextResponse.json(serialize({ message: `Removed ${body.quantity} unit(s) of ${variant.sku}.`, movement: result.movement, variant: variantPublic(fresh) }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
