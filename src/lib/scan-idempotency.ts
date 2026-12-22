import type { Prisma } from '@prisma/client';

/**
 * Claims a scan idempotency key inside the current transaction.
 * Returns true when the key is new, or false when the same request already committed.
 * Uses INSERT ... ON CONFLICT DO NOTHING so a duplicate never aborts the transaction.
 */
export async function claimScanKey(tx: Prisma.TransactionClient, id: string, scope: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO "ScanIdempotency" ("id", "scope") VALUES (${id}, ${scope})
    ON CONFLICT ("id") DO NOTHING RETURNING "id"`;
  return rows.length > 0;
}
