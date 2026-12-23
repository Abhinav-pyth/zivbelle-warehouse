import { prisma } from './db';
import { getDueFollowUps } from './customers';
import { getInvoiceSummary } from './invoices';
import { stuckOrderCutoffs } from './alerts';
import { cachedRead, CACHE_TAGS } from './server-cache';
import { utcTimestamp } from './sql-utils';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function istDateStr(d: Date): string {
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function istStartUtc(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000+05:30`);
}

function istEndUtc(dateStr: string): Date {
  return new Date(`${dateStr}T23:59:59.999+05:30`);
}

export interface DateRange {
  from: Date;
  to: Date;
  fromParam: string;
  toParam: string;
}

export function parseDateRange(fromRaw?: string | null, toRaw?: string | null, defaultDays = 30): DateRange {
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  const todayIst = istDateStr(new Date());

  let toParam = todayIst;
  if (toRaw && datePattern.test(toRaw)) {
    const candidate = istStartUtc(toRaw);
    if (!Number.isNaN(candidate.getTime())) toParam = toRaw;
  }

  let fromParam: string;
  if (fromRaw && datePattern.test(fromRaw)) {
    const candidate = istStartUtc(fromRaw);
    if (!Number.isNaN(candidate.getTime())) fromParam = fromRaw;
    else fromParam = addDays(toParam, -(defaultDays - 1));
  } else {
    fromParam = addDays(toParam, -(defaultDays - 1));
  }

  if (fromParam > toParam) {
    fromParam = addDays(toParam, -(defaultDays - 1));
  }

  const from = istStartUtc(fromParam);
  const to = istEndUtc(toParam);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
    const fallbackTo = todayIst;
    const fallbackFrom = addDays(fallbackTo, -(defaultDays - 1));
    return { from: istStartUtc(fallbackFrom), to: istEndUtc(fallbackTo), fromParam: fallbackFrom, toParam: fallbackTo };
  }
  return { from, to, fromParam, toParam };
}

async function loadDashboardData(range: DateRange, includeFinancial = true) {
  const { from, to, fromParam, toParam } = range;
  const now = new Date();

  const todayIst = istDateStr(now);
  const startToday = istStartUtc(todayIst);
  const endToday = istStartUtc(addDays(todayIst, 1));
  const { oneDayAgo, twoDaysAgo, sevenDaysAgo } = stuckOrderCutoffs(now);

  // All independent reads run together. The simple counters share one round trip
  // to keep the burst small against the connection pool.
  const [
    countRows,
    stockStatusRows,
    orderDayRows,
    catRows,
    movingRows,
    inventoryRows,
    lowStockRows,
    stuckRows,
    dueFollowUps,
    invoiceSummary,
    expenseAgg,
  ] = await Promise.all([
    prisma.$queryRaw<Array<{
      activeProducts: number;
      totalVariants: number;
      todayOrders: number;
      pendingPicking: number;
      pendingPacking: number;
      shippedInRange: number;
      openReturns: number;
      pendingInspection: number;
    }>>`
      SELECT
        (SELECT COUNT(*) FROM "Product" p WHERE p."deletedAt" IS NULL AND p."isActive" = true)::int AS "activeProducts",
        (SELECT COUNT(*) FROM "ProductVariant" v JOIN "Product" p ON p.id = v."productId"
          WHERE v."deletedAt" IS NULL AND v."isActive" = true AND p."deletedAt" IS NULL)::int AS "totalVariants",
        (SELECT COUNT(*) FROM "Order" o
          WHERE o."orderDate" >= ${utcTimestamp(startToday)}::timestamp AND o."orderDate" < ${utcTimestamp(endToday)}::timestamp)::int AS "todayOrders",
        (SELECT COUNT(*) FROM "Order" o WHERE o.status IN ('CONFIRMED', 'PICKING'))::int AS "pendingPicking",
        (SELECT COUNT(*) FROM "Order" o WHERE o.status IN ('PICKED', 'PACKING'))::int AS "pendingPacking",
        (SELECT COUNT(*) FROM "Order" o
          WHERE o.status IN ('SHIPPED', 'DELIVERED')
            AND o."dispatchedAt" >= ${utcTimestamp(from)}::timestamp AND o."dispatchedAt" <= ${utcTimestamp(to)}::timestamp)::int AS "shippedInRange",
        (SELECT COUNT(*) FROM "Return" r WHERE r.status IN ('REQUESTED', 'RECEIVED', 'INSPECTED'))::int AS "openReturns",
        (SELECT COUNT(*) FROM "Return" r WHERE r.status = 'RECEIVED')::int AS "pendingInspection"
    `,
    prisma.$queryRaw<Array<{
      low_stock: number;
      out_of_stock: number;
      healthy: number;
      total_on_hand: number;
      total_reserved: number;
      total_damaged: number;
    }>>`
      SELECT
        COUNT(*) FILTER (WHERE COALESCE(b."onHand", 0) - COALESCE(b."reserved", 0) > 0
          AND COALESCE(b."onHand", 0) - COALESCE(b."reserved", 0) <= v."reorderLevel")::int AS low_stock,
        COUNT(*) FILTER (WHERE COALESCE(b."onHand", 0) - COALESCE(b."reserved", 0) <= 0)::int AS out_of_stock,
        COUNT(*) FILTER (WHERE COALESCE(b."onHand", 0) - COALESCE(b."reserved", 0) > v."reorderLevel")::int AS healthy,
        COALESCE(SUM(b."onHand"), 0)::int AS total_on_hand,
        COALESCE(SUM(b."reserved"), 0)::int AS total_reserved,
        COALESCE(SUM(b."damaged"), 0)::int AS total_damaged
      FROM "InventoryBalance" b
      JOIN "ProductVariant" v ON v.id = b."variantId"
      JOIN "Product" p ON p.id = v."productId"
      WHERE v."deletedAt" IS NULL AND p."deletedAt" IS NULL
    `,
    prisma.$queryRaw<Array<{ day: Date; orders: number; value: number }>>`
      SELECT (o."orderDate" + INTERVAL '5 hours 30 minutes')::date AS day,
             COUNT(*)::int AS orders,
             COALESCE(SUM(o."totalAmount"), 0)::float8 AS value
      FROM "Order" o
      WHERE o."orderDate" >= ${utcTimestamp(from)}::timestamp AND o."orderDate" <= ${utcTimestamp(to)}::timestamp AND o.status <> 'CANCELLED'
      GROUP BY (o."orderDate" + INTERVAL '5 hours 30 minutes')::date
    `,
    includeFinancial
      ? prisma.$queryRaw<Array<{ category: string; units: number; revenue: number }>>`
          SELECT c.name AS category,
                 COALESCE(SUM(oi.quantity), 0)::int AS units,
                 COALESCE(SUM(oi."lineTotal"), 0)::float8 AS revenue
          FROM "OrderItem" oi
          JOIN "Order" o ON o.id = oi."orderId"
          JOIN "ProductVariant" v ON v.id = oi."variantId"
          JOIN "Product" p ON p.id = v."productId"
          JOIN "Category" c ON c.id = p."categoryId"
          WHERE o."orderDate" >= ${utcTimestamp(from)}::timestamp AND o."orderDate" <= ${utcTimestamp(to)}::timestamp AND o.status <> 'CANCELLED'
          GROUP BY c.name
        `
      : Promise.resolve([] as Array<{ category: string; units: number; revenue: number }>),
    prisma.$queryRaw<Array<{ productId: string; name: string; unitsSold: number; kind: string }>>`
      WITH sales AS (
        SELECT v."productId", COALESCE(SUM(oi.quantity), 0)::int AS units
        FROM "OrderItem" oi
        JOIN "Order" o ON o.id = oi."orderId"
        JOIN "ProductVariant" v ON v.id = oi."variantId"
        WHERE o."orderDate" >= ${utcTimestamp(from)}::timestamp AND o."orderDate" <= ${utcTimestamp(to)}::timestamp AND o.status <> 'CANCELLED'
        GROUP BY v."productId"
      ),
      products AS (
        SELECT DISTINCT p.id, p.name
        FROM "Product" p
        JOIN "ProductVariant" v ON v."productId" = p.id
        WHERE p."deletedAt" IS NULL AND v."deletedAt" IS NULL
      ),
      ranked AS (
        SELECT products.id AS "productId", products.name, COALESCE(sales.units, 0)::int AS "unitsSold"
        FROM products LEFT JOIN sales ON sales."productId" = products.id
      )
      SELECT "productId", name, "unitsSold", kind FROM (
        (SELECT "productId", name, "unitsSold", 'fast'::text AS kind FROM ranked ORDER BY "unitsSold" DESC, name ASC LIMIT 5)
        UNION ALL
        (SELECT "productId", name, "unitsSold", 'slow'::text AS kind FROM ranked ORDER BY "unitsSold" ASC, name ASC LIMIT 5)
      ) moving
    `,
    prisma.$queryRaw<Array<{ category: string; onHand: number; reserved: number; available: number }>>`
      SELECT cat.name AS category,
             COALESCE(SUM(COALESCE(b."onHand", 0)), 0)::int AS "onHand",
             COALESCE(SUM(COALESCE(b."reserved", 0)), 0)::int AS reserved,
             COALESCE(SUM(COALESCE(b."onHand", 0) - COALESCE(b."reserved", 0)), 0)::int AS available
      FROM "ProductVariant" v
      JOIN "Product" p ON p.id = v."productId"
      JOIN "Category" cat ON cat.id = p."categoryId"
      LEFT JOIN "InventoryBalance" b ON b."variantId" = v.id
      WHERE v."deletedAt" IS NULL AND p."deletedAt" IS NULL
      GROUP BY cat.name
      ORDER BY "onHand" DESC
    `,
    prisma.$queryRaw<Array<{
      variantId: string;
      productId: string;
      sku: string;
      productName: string;
      colour: string;
      size: string;
      onHand: number;
      reserved: number;
      available: number;
      reorderLevel: number;
    }>>`
      SELECT v.id AS "variantId", p.id AS "productId", v.sku, p.name AS "productName",
             col.name AS colour, sz.label AS size,
             COALESCE(b."onHand", 0)::int AS "onHand",
             COALESCE(b."reserved", 0)::int AS reserved,
             (COALESCE(b."onHand", 0) - COALESCE(b."reserved", 0))::int AS available,
             v."reorderLevel"::int AS "reorderLevel"
      FROM "ProductVariant" v
      JOIN "Product" p ON p.id = v."productId"
      JOIN "Colour" col ON col.id = v."colourId"
      JOIN "Size" sz ON sz.id = v."sizeId"
      LEFT JOIN "InventoryBalance" b ON b."variantId" = v.id
      WHERE v."deletedAt" IS NULL AND p."deletedAt" IS NULL
        AND v."isActive" = true AND p."isActive" = true
        AND (COALESCE(b."onHand", 0) - COALESCE(b."reserved", 0)) <= v."reorderLevel"
      ORDER BY available ASC, v.sku ASC
      LIMIT 20
    `,
    prisma.$queryRaw<Array<{
      id: string;
      orderNumber: string;
      status: string;
      orderDate: Date;
      totalAmount: number;
      customerName: string;
      total_stuck: number;
    }>>`
      SELECT o.id, o."orderNumber", o.status::text AS status, o."orderDate",
             o."totalAmount"::float8 AS "totalAmount", c.name AS "customerName",
             COUNT(*) OVER()::int AS total_stuck
      FROM "Order" o
      JOIN "Customer" c ON c.id = o."customerId"
      WHERE (o.status IN ('NEW', 'CONFIRMED', 'PICKING', 'PICKED') AND o."orderDate" <= ${utcTimestamp(oneDayAgo)}::timestamp)
         OR (o.status = 'PACKED' AND o."orderDate" <= ${utcTimestamp(twoDaysAgo)}::timestamp)
         OR (o.status = 'SHIPPED' AND o."orderDate" <= ${utcTimestamp(sevenDaysAgo)}::timestamp)
      ORDER BY o."orderDate" ASC, o.id ASC
      LIMIT 20
    `,
    getDueFollowUps(20, now),
    includeFinancial ? getInvoiceSummary(now) : Promise.resolve(null),
    includeFinancial
      ? prisma.expense.aggregate({ where: { spentOn: { gte: from, lte: to } }, _sum: { amount: true } })
      : Promise.resolve(null),
  ]);

  const counts = countRows[0] ?? {
    activeProducts: 0,
    totalVariants: 0,
    todayOrders: 0,
    pendingPicking: 0,
    pendingPacking: 0,
    shippedInRange: 0,
    openReturns: 0,
    pendingInspection: 0,
  };
  const activeProducts = Number(counts.activeProducts ?? 0);
  const totalVariants = Number(counts.totalVariants ?? 0);
  const todayOrders = Number(counts.todayOrders ?? 0);
  const pendingPicking = Number(counts.pendingPicking ?? 0);
  const pendingPacking = Number(counts.pendingPacking ?? 0);
  const shippedInRange = Number(counts.shippedInRange ?? 0);
  const openReturns = Number(counts.openReturns ?? 0);
  const pendingInspection = Number(counts.pendingInspection ?? 0);

  const statusRow = stockStatusRows[0] ?? {
    low_stock: 0, out_of_stock: 0, healthy: 0, total_on_hand: 0, total_reserved: 0, total_damaged: 0,
  };
  const physicalStock = Number(statusRow.total_on_hand ?? 0);
  const reservedStock = Number(statusRow.total_reserved ?? 0);
  const damagedStock = Number(statusRow.total_damaged ?? 0);
  const availableStock = physicalStock - reservedStock;
  const lowStockSkus = Number(statusRow.low_stock ?? 0);
  const outOfStockSkus = Number(statusRow.out_of_stock ?? 0);
  const healthyStockSkus = Number(statusRow.healthy ?? 0);
  const reorderRequiredSkus = lowStockSkus + outOfStockSkus;

  // Orders by day, grouped in PostgreSQL using the Asia/Kolkata business date.
  const dayMap = new Map<string, { date: string; orders: number; value: number }>();
  let cursor = fromParam;
  while (cursor <= toParam) {
    dayMap.set(cursor, { date: cursor, orders: 0, value: 0 });
    cursor = addDays(cursor, 1);
  }
  let rangeOrderCount = 0;
  let rangeOrderValue = 0;
  for (const row of orderDayRows) {
    const k = new Date(row.day).toISOString().slice(0, 10);
    const entry = dayMap.get(k);
    if (entry) {
      entry.orders += Number(row.orders);
      entry.value += Number(row.value);
    }
    rangeOrderCount += Number(row.orders);
    rangeOrderValue += Number(row.value);
  }
  const ordersByDay = [...dayMap.values()].map((r) => ({ ...r, value: Math.round(r.value * 100) / 100 }));

  const salesByCategory = catRows
    .map((row) => ({ category: row.category, revenue: Math.round(Number(row.revenue) * 100) / 100, units: Number(row.units) }))
    .sort((a, b) => b.revenue - a.revenue);

  const inventoryByCategory = inventoryRows.map((r) => ({
    category: r.category,
    onHand: Number(r.onHand),
    reserved: Number(r.reserved),
    available: Number(r.available),
  }));

  const fastMoving = movingRows
    .filter((r) => r.kind === 'fast')
    .map((r) => ({ productId: r.productId, name: r.name, unitsSold: Number(r.unitsSold) }));
  const slowMoving = movingRows
    .filter((r) => r.kind === 'slow')
    .map((r) => ({ productId: r.productId, name: r.name, unitsSold: Number(r.unitsSold) }));

  const lowStockItems = lowStockRows.map((row) => ({
    variantId: row.variantId,
    productId: row.productId,
    sku: row.sku,
    productName: row.productName,
    colour: row.colour,
    size: row.size,
    onHand: Number(row.onHand),
    reserved: Number(row.reserved),
    available: Number(row.available),
    reorderLevel: Number(row.reorderLevel),
    suggestedReorder: Math.max(0, Number(row.reorderLevel) - Number(row.available)),
  }));

  const stuckOrdersTotal = Number(stuckRows[0]?.total_stuck ?? 0);
  const stuckOrders = stuckRows.slice(0, 20).map((order) => ({
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    orderDate: new Date(order.orderDate).toISOString(),
    totalAmount: Number(order.totalAmount),
    customerName: order.customerName,
    ageDays: Math.floor((now.getTime() - new Date(order.orderDate).getTime()) / DAY_MS),
  }));

  return {
    range: { from: fromParam, to: toParam },
    metrics: {
      activeProducts,
      totalVariants,
      totalSkus: totalVariants,
      physicalStock,
      availableStock,
      reservedStock,
      damagedStock,
      todayOrders,
      pendingPicking,
      pendingPacking,
      shippedInRange,
      lowStockSkus,
      outOfStockSkus,
      healthyStockSkus,
      reorderRequiredSkus,
      stuckOrdersTotal,
      pendingInspection,
      openReturns,
      followUpsDueToday: dueFollowUps.count,
      outstandingInvoices: invoiceSummary?.outstanding ?? 0,
      overdueInvoices: invoiceSummary?.overdue ?? 0,
      paidThisMonthInvoices: invoiceSummary?.paidThisMonth ?? 0,
      draftInvoices: invoiceSummary?.draftCount ?? 0,
      totalExpenses: Math.round(Number(expenseAgg?._sum.amount ?? 0) * 100) / 100,
      rangeOrderCount,
      rangeOrderValue: includeFinancial ? Math.round(rangeOrderValue * 100) / 100 : 0,
    },
    charts: {
      ordersByDay,
      salesByCategory: includeFinancial ? salesByCategory : [],
      inventoryByCategory,
      fastMoving,
      slowMoving,
    },
    lowStockItems,
    stuckOrders,
    followUpsDueToday: dueFollowUps.items,
  };
}

export async function getDashboardData(range: DateRange, includeFinancial = true) {
  const cached = cachedRead(
    `dashboard:${range.fromParam}:${range.toParam}:${includeFinancial ? 'fin' : 'ops'}`,
    [CACHE_TAGS.dashboard],
    () => loadDashboardData(range, includeFinancial),
    60,
  );
  return cached();
}

export type DashboardData = Awaited<ReturnType<typeof getDashboardData>>;
