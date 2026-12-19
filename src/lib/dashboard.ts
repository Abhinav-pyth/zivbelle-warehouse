import { prisma } from './db';
import { getDueFollowUps } from './customers';

export interface DateRange {
  from: Date;
  to: Date;
  fromParam: string;
  toParam: string;
}

export function parseDateRange(fromRaw?: string | null, toRaw?: string | null, defaultDays = 30): DateRange {
  const today = new Date();
  const to = toRaw && /^\d{4}-\d{2}-\d{2}$/.test(toRaw) ? new Date(`${toRaw}T23:59:59.999Z`) : new Date(`${today.toISOString().slice(0, 10)}T23:59:59.999Z`);
  let from: Date;
  if (fromRaw && /^\d{4}-\d{2}-\d{2}$/.test(fromRaw)) {
    from = new Date(`${fromRaw}T00:00:00.000Z`);
  } else {
    from = new Date(to.getTime() - (defaultDays - 1) * 24 * 60 * 60 * 1000);
    from = new Date(`${from.toISOString().slice(0, 10)}T00:00:00.000Z`);
  }
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
    from = new Date(to.getTime() - (defaultDays - 1) * 24 * 60 * 60 * 1000);
    from = new Date(`${from.toISOString().slice(0, 10)}T00:00:00.000Z`);
  }
  return { from, to, fromParam: from.toISOString().slice(0, 10), toParam: to.toISOString().slice(0, 10) };
}

function dayKey(d: Date) {
  return d.toISOString().slice(0, 10);
}

export async function getDashboardData(range: DateRange) {
  const { from, to } = range;
  const startToday = new Date();
  startToday.setHours(0, 0, 0, 0);
  const endToday = new Date(startToday);
  endToday.setDate(endToday.getDate() + 1);

  const [products, variants, balances, todayOrders, pendingPicking, pendingPacking, shippedInRange, openReturns, pendingInspection, rangeOrders] =
    await Promise.all([
      prisma.product.count({ where: { deletedAt: null, isActive: true } }),
      prisma.productVariant.count({ where: { deletedAt: null, isActive: true, product: { deletedAt: null } } }),
      prisma.inventoryBalance.findMany({
        where: { variant: { deletedAt: null, product: { deletedAt: null } } },
        select: {
          variantId: true, onHand: true, reserved: true, damaged: true,
          variant: { select: { reorderLevel: true, productId: true } },
        },
      }),
      prisma.order.count({ where: { orderDate: { gte: startToday, lt: endToday } } }),
      prisma.order.count({ where: { status: { in: ['CONFIRMED', 'PICKING'] } } }),
      prisma.order.count({ where: { status: { in: ['PICKED', 'PACKING'] } } }),
      prisma.order.count({ where: { status: { in: ['SHIPPED', 'DELIVERED'] }, dispatchedAt: { gte: from, lte: to } } }),
      prisma.return.count({ where: { status: { in: ['REQUESTED', 'RECEIVED', 'INSPECTED'] } } }),
      prisma.return.count({ where: { status: 'RECEIVED' } }),
      prisma.order.findMany({
        where: { orderDate: { gte: from, lte: to } },
        select: { id: true, orderDate: true, status: true, totalAmount: true, channelId: true },
      }),
    ]);

  const physicalStock = balances.reduce((s, b) => s + b.onHand, 0);
  const reservedStock = balances.reduce((s, b) => s + b.reserved, 0);
  const availableStock = physicalStock - reservedStock;
  const lowStockSkus = balances.filter((b) => b.onHand - b.reserved > 0 && b.onHand - b.reserved <= b.variant.reorderLevel).length;
  const outOfStockSkus = balances.filter((b) => b.onHand - b.reserved <= 0).length;
  const healthyStockSkus = balances.filter((b) => b.onHand - b.reserved > b.variant.reorderLevel).length;
  const reorderRequiredSkus = lowStockSkus + outOfStockSkus;

  // Orders and value by day
  const dayMap = new Map<string, { date: string; orders: number; value: number }>();
  const cursor = new Date(from);
  while (cursor <= to) {
    dayMap.set(dayKey(cursor), { date: dayKey(cursor), orders: 0, value: 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  for (const o of rangeOrders) {
    if (o.status === 'CANCELLED') continue;
    const k = dayKey(o.orderDate);
    const row = dayMap.get(k);
    if (row) {
      row.orders += 1;
      row.value += Number(o.totalAmount);
    }
  }
  const ordersByDay = [...dayMap.values()].map((r) => ({ ...r, value: Math.round(r.value * 100) / 100 }));

  const saleItems = await prisma.orderItem.findMany({
    where: { order: { orderDate: { gte: from, lte: to }, status: { not: 'CANCELLED' } } },
    select: {
      variantId: true,
      quantity: true,
      lineTotal: true,
      variant: { select: { productId: true, product: { select: { name: true, category: { select: { name: true } } } } } },
    },
  });

  const catSales = new Map<string, { category: string; revenue: number; units: number }>();
  for (const item of saleItems) {
    const cat = item.variant.product.category.name;
    const row = catSales.get(cat) ?? { category: cat, revenue: 0, units: 0 };
    row.revenue += Number(item.lineTotal);
    row.units += item.quantity;
    catSales.set(cat, row);
  }
  const salesByCategory = [...catSales.values()].map((r) => ({ ...r, revenue: Math.round(r.revenue * 100) / 100 })).sort((a, b) => b.revenue - a.revenue);

  // Inventory value by category
  const invVariants = await prisma.productVariant.findMany({
    where: { deletedAt: null, product: { deletedAt: null } },
    select: {
      id: true, productId: true,
      product: { select: { name: true, category: { select: { name: true } } } },
      balance: { select: { onHand: true, reserved: true } },
    },
  });
  const catInv = new Map<string, { category: string; onHand: number; available: number; reserved: number }>();
  for (const v of invVariants) {
    const cat = v.product.category.name;
    const row = catInv.get(cat) ?? { category: cat, onHand: 0, available: 0, reserved: 0 };
    row.onHand += v.balance?.onHand ?? 0;
    row.reserved += v.balance?.reserved ?? 0;
    row.available += (v.balance?.onHand ?? 0) - (v.balance?.reserved ?? 0);
    catInv.set(cat, row);
  }
  const inventoryByCategory = [...catInv.values()].sort((a, b) => b.onHand - a.onHand);

  // Fast and slow moving products by units sold in the range
  const salesByProduct = new Map<string, number>();
  for (const item of saleItems) {
    const pid = item.variant.productId;
    salesByProduct.set(pid, (salesByProduct.get(pid) ?? 0) + item.quantity);
  }
  const productNames = new Map<string, string>();
  for (const v of invVariants) productNames.set(v.productId, v.product.name);
  const productSales = [...productNames.entries()].map(([productId, name]) => ({ productId, name, unitsSold: salesByProduct.get(productId) ?? 0 }));
  const fastMoving = [...productSales].sort((a, b) => b.unitsSold - a.unitsSold || a.name.localeCompare(b.name)).slice(0, 5);
  const slowMoving = [...productSales].sort((a, b) => a.unitsSold - b.unitsSold || a.name.localeCompare(b.name)).slice(0, 5);

  // Low-stock SKUs with a suggested reorder quantity.
  const lowStockVariants = await prisma.productVariant.findMany({
    where: { deletedAt: null, isActive: true, product: { deletedAt: null, isActive: true } },
    select: {
      id: true,
      sku: true,
      reorderLevel: true,
      product: { select: { id: true, name: true } },
      colour: { select: { name: true } },
      size: { select: { label: true } },
      balance: { select: { onHand: true, reserved: true } },
    },
  });
  const lowStockItems = lowStockVariants
    .map((variant) => {
      const onHand = variant.balance?.onHand ?? 0;
      const reserved = variant.balance?.reserved ?? 0;
      const available = onHand - reserved;
      return {
        variantId: variant.id,
        productId: variant.product.id,
        sku: variant.sku,
        productName: variant.product.name,
        colour: variant.colour.name,
        size: variant.size.label,
        onHand,
        reserved,
        available,
        reorderLevel: variant.reorderLevel,
        suggestedReorder: Math.max(0, variant.reorderLevel - available),
      };
    })
    .filter((row) => row.available <= row.reorderLevel)
    .sort((a, b) => a.available - b.available || a.sku.localeCompare(b.sku))
    .slice(0, 20);

  // Orders that have been sitting in an unfinished state for too long.
  const candidateStuckOrders = await prisma.order.findMany({
    where: {
      status: { in: ['NEW', 'CONFIRMED', 'PICKING', 'PICKED', 'PACKING', 'PACKED', 'SHIPPED'] },
      orderDate: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) },
    },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      orderDate: true,
      totalAmount: true,
      customer: { select: { name: true } },
    },
    orderBy: { orderDate: 'asc' },
    take: 50,
  });
  const filteredStuckOrders = candidateStuckOrders
    .map((order) => {
      const ageDays = Math.floor((Date.now() - new Date(order.orderDate).getTime()) / (24 * 60 * 60 * 1000));
      return { ...order, ageDays };
    })
    .filter((order) => {
      if (order.status === 'SHIPPED') return order.ageDays >= 7;
      if (order.status === 'PACKED') return order.ageDays >= 2;
      return order.ageDays >= 1;
    });
  const stuckOrdersTotal = filteredStuckOrders.length;
  const stuckOrders = filteredStuckOrders
    .slice(0, 20)
    .map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      orderDate: new Date(order.orderDate).toISOString(),
      totalAmount: Number(order.totalAmount),
      customerName: order.customer.name,
      ageDays: order.ageDays,
    }));

  const dueFollowUps = await getDueFollowUps();

  return {
    range: { from: range.fromParam, to: range.toParam },
    metrics: {
      activeProducts: products,
      totalVariants: variants,
      totalSkus: variants,
      physicalStock,
      availableStock,
      reservedStock,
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
    },
    charts: {
      ordersByDay,
      salesByCategory,
      inventoryByCategory,
      fastMoving,
      slowMoving,
    },
    lowStockItems,
    stuckOrders,
    followUpsDueToday: dueFollowUps.items,
  };
}

export type DashboardData = Awaited<ReturnType<typeof getDashboardData>>;
