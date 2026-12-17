import type { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from './db';
import { logger } from './logger';

type Db = PrismaClient | Prisma.TransactionClient;

export async function audit(
  db: Db,
  data: {
    userId?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    details?: unknown;
    ipAddress?: string | null;
  },
) {
  try {
    const details = data.details === undefined ? undefined : (JSON.parse(JSON.stringify(data.details)) as Prisma.InputJsonValue);
    await db.auditLog.create({
      data: {
        userId: data.userId ?? null,
        action: data.action,
        entityType: data.entityType,
        entityId: data.entityId ?? null,
        details,
        ipAddress: data.ipAddress ?? null,
      },
    });
  } catch (error) {
    logger.error('audit log write failed', { action: data.action, error: String(error) });
  }
}

export function auditSafe(data: {
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: unknown;
  ipAddress?: string | null;
}) {
  return audit(prisma, data);
}
