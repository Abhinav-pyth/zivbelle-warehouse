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
  supplierId: z.string().nullable().optional(),
  purchaseReference: z.string().trim().max(120).nullable().optional(),
  date: z.string().trim().nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  idempotencyKey: z.string().trim().max(150).nullable().optional(),
}).refine((d) => Boolean(d.variantId || d.sku), { message: 'Provide variantId or sku.' });

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'inventory.receive' });
    const body = schema.parse(await readJson(request));
    const variant = body.variantId
      ? await prisma.productVariant.findUnique({ where: { id: body.variantId }, include: variantInclude })
      : await findVariantByCode(body.sku ?? '');
    if (!variant) throw new ApiError(404, 'Product variant not found.', 'VARIANT_NOT_FOUND');
    if (!variant.isActive || variant.deletedAt || !variant.product.isActive || variant.product.deletedAt) {
      throw new ApiError(422, `SKU ${variant.sku} is inactive and cannot receive stock.`, 'VARIANT_INACTIVE');
    }
    const supplier = body.supplierId ? await prisma.supplier.findFirst({ where: { id: body.supplierId, deletedAt: null } }) : null;
    if (body.supplierId && !supplier) throw new ApiError(422, 'Selected supplier was not found.', 'INVALID_SUPPLIER');
    let occurredAt: Date | null = null;
    if (body.date) {
      occurredAt = new Date(body.date.length === 10 ? `${body.date}T12:00:00.000Z` : body.date);
      if (Number.isNaN(occurredAt.getTime())) throw new ApiError(422, 'Received date is invalid.', 'INVALID_DATE');
    }
    const result = await prisma.$transaction(async (tx) => {
      const out = await applyMovement(tx, {
        variantId: variant.id,
        type: 'STOCK_IN',
        onHandDelta: body.quantity,
        reason: `Stock in${body.purchaseReference ? `: ${body.purchaseReference}` : ''}`,
        referenceType: 'PURCHASE',
        referenceId: body.purchaseReference?.trim() || null,
        notes: [supplier ? `Supplier: ${supplier.name}` : null, body.notes?.trim() || null].filter(Boolean).join(' | ') || null,
        createdById: user.id,
        idempotencyKey: body.idempotencyKey || null,
        occurredAt,
      });
      if (out.duplicate) throw new ApiError(409, 'This stock-in request was already processed (duplicate idempotency key).', 'DUPLICATE_REQUEST');
      return out;
    }, TX_OPTIONS);
    const fresh = await prisma.productVariant.findUniqueOrThrow({ where: { id: variant.id }, include: variantInclude });
    await auditSafe({
      userId: user.id, action: 'STOCK_IN', entityType: 'INVENTORY', entityId: variant.id, ipAddress: clientIp(request),
      details: { sku: variant.sku, quantity: body.quantity, supplier: supplier?.name ?? null, purchaseReference: body.purchaseReference ?? null, movementId: result.movement.id },
    });
    return NextResponse.json(serialize({ message: `Received ${body.quantity} unit(s) of ${variant.sku}.`, movement: result.movement, variant: variantPublic(fresh) }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
