import { Prisma, MovementType, type InventoryBalance, type InventoryMovement, type RoleCode, type WarehouseLocation } from '@prisma/client';
import { ApiError } from './http';

type Tx = Prisma.TransactionClient;

export interface MovementInput {
  variantId: string;
  warehouseId?: string;
  type: MovementType;
  onHandDelta?: number;
  reservedDelta?: number;
  reason?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
  notes?: string | null;
  createdById?: string | null;
  idempotencyKey?: string | null;
  /** Controlled negative-stock exception. Honoured only when actorRole is ADMIN. */
  allowNegative?: boolean;
  actorRole?: RoleCode | null;
  /** Business date of the movement (for example the goods receipt date). Defaults to now. */
  occurredAt?: Date | null;
}

export async function getDefaultWarehouse(tx: Tx | Prisma.DefaultPrismaClient) {
  const warehouse = await tx.warehouse.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
  if (!warehouse) throw new ApiError(500, 'No warehouse is configured. Run the database seed.', 'NO_WAREHOUSE');
  return warehouse;
}

/**
 * Locks the balance row for update. Must be called inside an interactive transaction.
 * Rows are locked in variantId order by multi-line callers to avoid deadlocks.
 */
export async function lockBalance(tx: Tx, variantId: string, warehouseId?: string) {
  const whId = warehouseId ?? (await getDefaultWarehouse(tx)).id;
  const variant = await tx.productVariant.findUnique({ where: { id: variantId }, select: { locationId: true, deletedAt: true } });
  if (!variant) throw new ApiError(404, 'Product variant not found.', 'VARIANT_NOT_FOUND');
  await tx.inventoryBalance.upsert({
    where: { variantId },
    create: { variantId, warehouseId: whId, locationId: variant.locationId },
    update: {},
  });
  await tx.$queryRaw`SELECT id FROM "InventoryBalance" WHERE "variantId" = ${variantId} FOR UPDATE`;
  const balance = await tx.inventoryBalance.findUniqueOrThrow({ where: { variantId } });
  return { balance, warehouseId: whId, locationId: variant.locationId };
}

/**
 * Applies a movement to an already locked balance row. This is the ONLY function
 * that changes on-hand or reserved quantities, and it always writes a ledger row.
 */
export async function moveLockedBalance(
  tx: Tx,
  balance: InventoryBalance,
  input: Omit<MovementInput, 'variantId' | 'warehouseId'>,
): Promise<{ movement: InventoryMovement; balance: InventoryBalance; duplicate: boolean }> {
  if (input.idempotencyKey) {
    const existing = await tx.inventoryMovement.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) {
      return { movement: existing, balance, duplicate: true };
    }
  }
  const onHandDelta = input.onHandDelta ?? 0;
  const reservedDelta = input.reservedDelta ?? 0;
  if (!Number.isInteger(onHandDelta) || !Number.isInteger(reservedDelta)) {
    throw new ApiError(422, 'Stock delta must be a whole number.', 'INVALID_QUANTITY');
  }
  if (onHandDelta === 0 && reservedDelta === 0) {
    throw new ApiError(422, 'Stock movement must change at least one quantity.', 'EMPTY_MOVEMENT');
  }
  const allowNegative = Boolean(input.allowNegative);
  if (allowNegative) {
    if (input.actorRole !== 'ADMIN') {
      throw new ApiError(403, 'Only an administrator can allow negative stock.', 'NEGATIVE_STOCK_FORBIDDEN');
    }
    if (!input.reason || input.reason.trim().length < 3) {
      throw new ApiError(422, 'A reason is required for a negative stock exception.', 'REASON_REQUIRED');
    }
  }

  const newOnHand = balance.onHand + onHandDelta;
  const newReserved = balance.reserved + reservedDelta;

  if (newReserved < 0) {
    throw new ApiError(409, `Reserved stock cannot become negative for this item.`, 'INVALID_RESERVATION');
  }
  if (!allowNegative) {
    if (newOnHand < 0) {
      throw new ApiError(409, `Insufficient physical stock. On hand: ${balance.onHand}, requested change: ${onHandDelta}.`, 'INSUFFICIENT_STOCK');
    }
    if (newReserved > newOnHand) {
      const available = balance.onHand - balance.reserved;
      throw new ApiError(
        409,
        `Insufficient available stock. Available: ${available}, requested: ${Math.max(onHandDelta, reservedDelta, -onHandDelta)}.`,
        'INSUFFICIENT_STOCK',
        { available, onHand: balance.onHand, reserved: balance.reserved },
      );
    }
  }

  const data: Prisma.InventoryBalanceUpdateInput = {
    onHand: newOnHand,
    reserved: newReserved,
  };
  if (input.type === 'OPENING') data.openingStock = { increment: onHandDelta };
  if (input.type === 'STOCK_IN') data.totalReceived = { increment: onHandDelta };
  if (input.type === 'SALE') data.totalSold = { increment: -onHandDelta };
  if (input.type === 'RETURN') data.totalReturned = { increment: onHandDelta };
  if (input.type === 'DAMAGE') {
    data.damaged = { increment: -onHandDelta };
    data.totalDamaged = { increment: -onHandDelta };
  }

  const updated = await tx.inventoryBalance.update({ where: { id: balance.id }, data });
  const movement = await tx.inventoryMovement.create({
    data: {
      variantId: balance.variantId,
      warehouseId: balance.warehouseId,
      type: input.type,
      quantity: Math.abs(onHandDelta || reservedDelta),
      onHandDelta,
      reservedDelta,
      balanceOnHand: newOnHand,
      balanceReserved: newReserved,
      reason: input.reason?.trim() || null,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      notes: input.notes?.trim() || null,
      createdById: input.createdById ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
      ...(input.occurredAt ? { createdAt: input.occurredAt } : {}),
    },
  });
  return { movement, balance: updated, duplicate: false };
}

/** Locks the balance and applies a movement in the current transaction. */
export async function applyMovement(tx: Tx, input: MovementInput) {
  const whId = input.warehouseId ?? (await getDefaultWarehouse(tx)).id;
  const { balance, warehouseId } = await lockBalance(tx, input.variantId, whId);
  const { variantId: _v, warehouseId: _w, ...rest } = input;
  const result = await moveLockedBalance(tx, balance, rest);
  return { ...result, warehouseId };
}

export const TX_OPTIONS = {
  maxWait: 10_000,
  timeout: 30_000,
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
} as const;

export function availableOf(balance: { onHand: number; reserved: number }) {
  return balance.onHand - balance.reserved;
}

export interface LocationTransferInput {
  variantId: string;
  toLocationId: string | null;
  quantity?: number;
  reason?: string | null;
  notes?: string | null;
  createdById?: string | null;
  idempotencyKey?: string | null;
}

/** Moves a variant's stock to another location in the same warehouse and writes one immutable TRANSFER movement. */
export async function transferLocation(tx: Tx, input: LocationTransferInput) {
  if (input.idempotencyKey) {
    const existing = await tx.inventoryMovement.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) {
      const balance = await tx.inventoryBalance.findUniqueOrThrow({ where: { variantId: input.variantId } });
      return { movement: existing, balance, duplicate: true };
    }
  }

  const { balance, warehouseId } = await lockBalance(tx, input.variantId);
  const variant = await tx.productVariant.findUnique({
    where: { id: input.variantId },
    select: { id: true, isActive: true, deletedAt: true, product: { select: { isActive: true, deletedAt: true } } },
  });
  if (!variant) throw new ApiError(404, 'Product variant not found.', 'VARIANT_NOT_FOUND');
  if (!variant.isActive || variant.deletedAt || !variant.product.isActive || variant.product.deletedAt) {
    throw new ApiError(422, 'Inactive variants cannot be transferred.', 'VARIANT_INACTIVE');
  }

  const toLocationId = input.toLocationId;
  if (toLocationId !== null) {
    const toLocation = await tx.warehouseLocation.findUnique({ where: { id: toLocationId } });
    if (!toLocation || !toLocation.isActive) {
      throw new ApiError(422, 'Select a valid warehouse location.', 'INVALID_LOCATION');
    }
    if (toLocation.warehouseId !== warehouseId) {
      throw new ApiError(422, 'Destination location must be in the same warehouse.', 'INVALID_LOCATION');
    }
  }

  if (balance.locationId === toLocationId) {
    throw new ApiError(409, 'Stock is already at the selected location.', 'SAME_LOCATION');
  }

  const quantity = input.quantity === undefined ? balance.onHand : input.quantity;
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > balance.onHand) {
    throw new ApiError(422, 'Transfer quantity must be between 0 and the on-hand quantity.', 'INVALID_QUANTITY');
  }

  await tx.productVariant.update({
    where: { id: input.variantId },
    data: toLocationId ? { location: { connect: { id: toLocationId } } } : { location: { disconnect: true } },
  });
  const updatedBalance = await tx.inventoryBalance.update({
    where: { id: balance.id },
    data: { locationId: toLocationId },
  });

  const movement = await tx.inventoryMovement.create({
    data: {
      variantId: balance.variantId,
      warehouseId,
      type: MovementType.TRANSFER,
      quantity,
      onHandDelta: 0,
      reservedDelta: 0,
      balanceOnHand: balance.onHand,
      balanceReserved: balance.reserved,
      reason: input.reason?.trim() || null,
      referenceType: 'LOCATION_TRANSFER',
      referenceId: toLocationId,
      notes: input.notes?.trim() || null,
      createdById: input.createdById ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
      fromLocationId: balance.locationId,
      toLocationId,
    },
  });

  return { movement, balance: updatedBalance, duplicate: false };
}
