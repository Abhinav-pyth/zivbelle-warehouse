import { PrismaClient } from '@prisma/client';
import { CACHE_TAGS, dropCache } from './server-cache';
import { recordDbQuery } from './monitoring';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

const base =
  globalForPrisma.prisma ??
  new PrismaClient({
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
