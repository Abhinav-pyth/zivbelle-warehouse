import type { Prisma, PrismaClient } from '@prisma/client';
import { after } from 'next/server';
import { prisma } from './db';
import { logger } from './logger';

type Db = PrismaClient | Prisma.TransactionClient;

export type AuditEntry = {
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: unknown;
  ipAddress?: string | null;
};

/** Write an audit row. Errors are caught, so a failed write never fails the caller. */
export async function audit(db: Db, data: AuditEntry) {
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

/**
 * Write an audit row without holding up the response.
 * Inside a request, Next.js runs the write after the response is sent.
 * Outside a request (scripts, tests), the write runs and is awaited here.
 */
export async function auditSafe(data: AuditEntry) {
  const task = () => audit(prisma, data);
  try {
    after(task);
  } catch {
    // No request scope (for example a script or a direct route call in a test).
    await task();
  }
}
