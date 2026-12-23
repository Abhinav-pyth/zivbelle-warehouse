import { PrismaClient } from '@prisma/client';
import { CACHE_TAGS, dropCache } from './server-cache';
import { recordDbQuery } from './monitoring';

/**
 * Pool settings for the Prisma client.
 *
 * On Vercel each warm function has its own pool, and Fluid compute lets one
 * instance serve several requests at once. The Prisma default pool
 * (physical CPUs * 2 + 1) and 10 second wait can fail with P2024 when a page
 * sends many queries in parallel or when requests share one instance. Keep the
 * pool small on Vercel and wait a little longer. URL values that are already
 * set (for example by the database host) are kept.
 */
export function databaseUrl(raw = process.env.DATABASE_URL): string | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') return raw;
    if (process.env.VERCEL && !url.searchParams.has('connection_limit')) {
      url.searchParams.set('connection_limit', '3');
    }
    if (!url.searchParams.has('pool_timeout')) {
      url.searchParams.set('pool_timeout', '20');
    }
    return url.toString();
  } catch {
    return raw;
  }
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

const base =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasourceUrl: databaseUrl(),
    log: process.env.PRISMA_QUERY_LOG === '1' ? ['query', 'warn', 'error'] : (process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error']),
  });

if (!globalForPrisma.prisma) {
  (base as unknown as { $on: (event: string, cb: (e: { target: string; duration: number; query: string }) => void) => void }).$on('query', (event) => {
    recordDbQuery(undefined, event.target, event.duration, event.query);
  });
}

const dashboardModels = new Set([
  'Product',
  'ProductVariant',
  'InventoryBalance',
  'Order',
  'OrderItem',
  'Return',
  'ReturnItem',
  'CustomerFollowUp',
  'Customer',
  'Purchase',
  'PurchaseItem',
  'InventoryMovement',
  'Invoice',
  'InvoicePayment',
  'Expense',
]);

function invalidate(action: string, model: string | undefined) {
  if (model && dashboardModels.has(model) && /^(create|update|delete|upsert)/.test(action)) {
    dropCache(CACHE_TAGS.dashboard);
  }
}

export const prisma = base.$extends({
  query: {
    $allModels: {
      async create({ model, args, query }) {
        const result = await query(args);
        invalidate('create', model);
        return result;
      },
      async createMany({ model, args, query }) {
        const result = await query(args);
        invalidate('createMany', model);
        return result;
      },
      async update({ model, args, query }) {
        const result = await query(args);
        invalidate('update', model);
        return result;
      },
      async updateMany({ model, args, query }) {
        const result = await query(args);
        invalidate('updateMany', model);
        return result;
      },
      async delete({ model, args, query }) {
        const result = await query(args);
        invalidate('delete', model);
        return result;
      },
      async deleteMany({ model, args, query }) {
        const result = await query(args);
        invalidate('deleteMany', model);
        return result;
      },
      async upsert({ model, args, query }) {
        const result = await query(args);
        invalidate('upsert', model);
        return result;
      },
    },
  },
}) as unknown as PrismaClient;

if (!globalForPrisma.prisma) globalForPrisma.prisma = base;
if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = base;
