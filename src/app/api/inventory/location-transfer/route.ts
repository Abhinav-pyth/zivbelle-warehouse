import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson, clientIp } from '@/lib/http';
import { transferLocation, TX_OPTIONS } from '@/lib/inventory';
import { findVariantByCode, variantPublic } from '@/lib/variant-lookup';
import { variantInclude } from '@/lib/products';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

const schema = z.object({
  variantId: z.string().optional(),
  sku: z.string().trim().optional(),
  toLocationId: z.string().trim().nullable().optional(),
  quantity: z.number().int().min(0).max(1_000_000).optional(),
  reason: z.string().trim().min(3, 'Enter a reason for the transfer.').max(300),
  notes: z.string().trim().max(1000).nullable().optional(),
  idempotencyKey: z.string().trim().max(150).nullable().optional(),
}).refine((d) => Boolean(d.variantId || d.sku), { message: 'Provide variantId or sku.' });

/** Moves a variant's stock to another location and writes one immutable TRANSFER movement. */
export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'inventory.adjust' });
    const body = schema.parse(await readJson(request));
    const variant = body.variantId
      ? await prisma.productVariant.findUnique({ where: { id: body.variantId }, include: variantInclude })
      : await findVariantByCode(body.sku ?? '');
    if (!variant) throw new ApiError(404, 'Product variant not found.', 'VARIANT_NOT_FOUND');
    if (!variant.isActive || variant.deletedAt || !variant.product.isActive || variant.product.deletedAt) {
      throw new ApiError(422, `SKU ${variant.sku} is inactive and cannot be transferred.`, 'VARIANT_INACTIVE');
    }
    const result = await prisma.$transaction(async (tx) => {
      const out = await transferLocation(tx, {
        variantId: variant.id,
        toLocationId: body.toLocationId ?? null,
        quantity: body.quantity,
        reason: body.reason.trim(),
        notes: body.notes?.trim() || null,
        createdById: user.id,
        idempotencyKey: body.idempotencyKey || null,
      });
      if (out.duplicate) throw new ApiError(409, 'This location transfer was already processed (duplicate idempotency key).', 'DUPLICATE_REQUEST');
      return out;
    }, TX_OPTIONS);
    const fresh = await prisma.productVariant.findUniqueOrThrow({ where: { id: variant.id }, include: variantInclude });
    await auditSafe({
      userId: user.id, action: 'LOCATION_TRANSFER', entityType: 'INVENTORY', entityId: variant.id, ipAddress: clientIp(request),
      details: { sku: variant.sku, fromLocationId: result.movement.fromLocationId, toLocationId: result.movement.toLocationId, quantity: result.movement.quantity, movementId: result.movement.id },
    });
    return NextResponse.json(serialize({ message: `Transferred ${result.movement.quantity} unit(s) of ${variant.sku} to the selected location.`, movement: result.movement, variant: variantPublic(fresh) }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}