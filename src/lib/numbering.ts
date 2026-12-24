import type { Prisma } from '@prisma/client';
import { ApiError } from './http';

type Tx = Prisma.TransactionClient;

export function dateStamp(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

/**
 * Generates a sequential, human-readable number (e.g. ZB-ORD-20261215-0001).
 * A PostgreSQL transaction-level advisory lock serialises number allocation.
 */
export async function nextDocumentNumber(tx: Tx, kind: 'ORD' | 'PUR' | 'RET' | 'CNT' | 'PRD' | 'INV' | 'PO', date = new Date()) {
  const prefix = `ZB-${kind}-${dateStamp(date)}-`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${prefix}))`;
  let table: 'Order' | 'Purchase' | 'Return' | 'StockCount' | 'Product' | 'Invoice' | 'PurchaseOrder';
  let column: string;
  if (kind === 'ORD') {
    table = 'Order';
    column = 'orderNumber';
  } else if (kind === 'PUR') {
    table = 'Purchase';
    column = 'purchaseNumber';
  } else if (kind === 'RET') {
    table = 'Return';
    column = 'returnNumber';
  } else if (kind === 'CNT') {
    table = 'StockCount';
    column = 'countNumber';
  } else if (kind === 'INV') {
    table = 'Invoice';
    column = 'invoiceNumber';
  } else if (kind === 'PO') {
    table = 'PurchaseOrder';
    column = 'poNumber';
  } else {
    table = 'Product';
    column = 'productCode';
  }
  const rows = await tx.$queryRawUnsafe<Array<{ n: string | number }>>(
    `SELECT "${column}" AS n FROM "${table}" WHERE "${column}" LIKE $1 ORDER BY "${column}" DESC LIMIT 1`,
    `${prefix}%`,
  );
  let next = 1;
  if (rows.length > 0) {
    const last = String(rows[0].n).slice(prefix.length);
    const parsed = Number.parseInt(last, 10);
    if (Number.isFinite(parsed)) next = parsed + 1;
  }
  if (next > 99999) throw new ApiError(409, 'Daily document number limit reached.', 'NUMBER_LIMIT');
  return `${prefix}${String(next).padStart(4, '0')}`;
}
