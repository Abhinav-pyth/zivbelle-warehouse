import { prisma } from './db';
import { cachedRead, CACHE_TAGS } from './server-cache';
import { utcTimestamp } from './sql-utils';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface AlertsSummary {
  outOfStock: number;
  lowStock: number;
  healthyStock: number;
  reorderRequired: number;
  stuckOrders: number;
  pendingInspection: number;
  followUpsDueToday: number;
  total: number;
}

/** Cut-off dates used to decide whether an open order is stuck. Shared with the dashboard. */
export function stuckOrderCutoffs(now = new Date()) {
  return {
    oneDayAgo: new Date(now.getTime() - DAY_MS),
    twoDaysAgo: new Date(now.getTime() - 2 * DAY_MS),
    sevenDaysAgo: new Date(now.getTime() - 7 * DAY_MS),
  };
}

async function loadAlertsSummary(now = new Date()): Promise<AlertsSummary> {
  const todayIst = new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
  const followUpEnd = new Date(`${todayIst}T23:59:59.999+05:30`);
  const { oneDayAgo, twoDaysAgo, sevenDaysAgo } = stuckOrderCutoffs(now);

  // One round trip with small aggregate subqueries. No charts, orders list, or financial data.
  const rows = await prisma.$queryRaw<Array<{
    low_stock: number;
    out_of_stock: number;
    healthy: number;
    stuck_orders: number;
    pending_inspection: number;
    follow_ups_due: number;
  }>>`
    WITH stock AS (
      SELECT
        COUNT(*) FILTER (WHERE COALESCE(b."onHand", 0) - COALESCE(b."reserved", 0) > 0
          AND COALESCE(b."onHand", 0) - COALESCE(b."reserved", 0) <= v."reorderLevel")::int AS low_stock,
        COUNT(*) FILTER (WHERE COALESCE(b."onHand", 0) - COALESCE(b."reserved", 0) <= 0)::int AS out_of_stock,
        COUNT(*) FILTER (WHERE COALESCE(b."onHand", 0) - COALESCE(b."reserved", 0) > v."reorderLevel")::int AS healthy
      FROM "InventoryBalance" b
      JOIN "ProductVariant" v ON v.id = b."variantId"
      JOIN "Product" p ON p.id = v."productId"
      WHERE v."deletedAt" IS NULL AND p."deletedAt" IS NULL
    ),
    stuck AS (
      SELECT COUNT(*)::int AS stuck_orders
      FROM "Order" o
      WHERE (o.status IN ('NEW', 'CONFIRMED', 'PICKING', 'PICKED') AND o."orderDate" <= ${utcTimestamp(oneDayAgo)}::timestamp)
         OR (o.status = 'PACKED' AND o."orderDate" <= ${utcTimestamp(twoDaysAgo)}::timestamp)
         OR (o.status = 'SHIPPED' AND o."orderDate" <= ${utcTimestamp(sevenDaysAgo)}::timestamp)
    )
    SELECT
      stock.low_stock,
      stock.out_of_stock,
      stock.healthy,
      stuck.stuck_orders,
      (SELECT COUNT(*)::int FROM "Return" r WHERE r.status = 'RECEIVED') AS pending_inspection,
      (SELECT COUNT(*)::int FROM "CustomerFollowUp" f WHERE f.status = 'OPEN' AND f."dueDate" <= ${utcTimestamp(followUpEnd)}::timestamp) AS follow_ups_due
    FROM stock, stuck
  `;

  const row = rows[0];
  const lowStock = Number(row?.low_stock ?? 0);
  const outOfStock = Number(row?.out_of_stock ?? 0);
  const healthyStock = Number(row?.healthy ?? 0);
  const stuckOrders = Number(row?.stuck_orders ?? 0);
  const pendingInspection = Number(row?.pending_inspection ?? 0);
  const followUpsDueToday = Number(row?.follow_ups_due ?? 0);

  return {
    outOfStock,
    lowStock,
    healthyStock,
    reorderRequired: lowStock + outOfStock,
    stuckOrders,
    pendingInspection,
    followUpsDueToday,
    total: outOfStock + lowStock + stuckOrders + pendingInspection + followUpsDueToday,
  };
}

const cachedAlerts = cachedRead('alerts-summary', [CACHE_TAGS.dashboard], () => loadAlertsSummary(), 60);

/** Lightweight header alert counts, cached for 60 seconds and cleared by data mutations. */
export async function getAlertsSummary(): Promise<AlertsSummary> {
  return cachedAlerts();
}
