import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { cache } from 'react';
import { CACHE_TAGS, dropCache } from './server-cache';
import { recordDbError, recordDbQuery } from './monitoring';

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
      // Keep a small per-instance pool: enough for Fluid compute concurrency,
      // but not so large that many instances exhaust Neon's connection limit.
      url.searchParams.set('connection_limit', '3');
    }
    if (!url.searchParams.has('pool_timeout')) {
      url.searchParams.set('pool_timeout', '10');
    }
    if (!url.searchParams.has('connect_timeout')) {
      // Helps Neon wake from idle without being mistaken for a pool timeout.
      url.searchParams.set('connect_timeout', '10');
    }
    if (!url.searchParams.has('pgbouncer')) {
      // Neon exposes a PgBouncer pooler; disabling prepared statements avoids
      // "prepared statement does not exist" errors in transaction mode.
      url.searchParams.set('pgbouncer', 'true');
    }
    return url.toString();
  } catch {
    return raw;
  }
}

function isCloudflareWorker() {
  return typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';
}

function buildClient(): PrismaClient {
  const url = databaseUrl();
  // Prisma's Postgres driver adapter runs on both Node.js and Cloudflare Workers
  // (the old native query engine binary cannot run on Workers).
  const adapter = url ? new PrismaPg({ connectionString: url }) : undefined;
  const base = new PrismaClient({
    adapter,
    log: process.env.PRISMA_QUERY_LOG === '1' ? ['query', 'warn', 'error'] : (process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error']),
  });

  (base as unknown as { $on: (event: string, cb: (e: { target: string; duration: number; query: string }) => void) => void }).$on('query', (event) => {
    recordDbQuery(undefined, event.target, event.duration, event.query);
  });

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

  const invalidate = (action: string, model: string | undefined) => {
    if (model && dashboardModels.has(model) && /^(create|update|delete|upsert)/.test(action)) {
      dropCache(CACHE_TAGS.dashboard);
    }
  };

  const extended = base.$extends({
    query: {
      $allModels: {
        async findUnique({ model, args, query }) {
          return withDbRetry(`findUnique:${model ?? 'unknown'}`, () => query(args));
        },
        async findUniqueOrThrow({ model, args, query }) {
          return withDbRetry(`findUniqueOrThrow:${model ?? 'unknown'}`, () => query(args));
        },
        async findFirst({ model, args, query }) {
          return withDbRetry(`findFirst:${model ?? 'unknown'}`, () => query(args));
        },
        async findFirstOrThrow({ model, args, query }) {
          return withDbRetry(`findFirstOrThrow:${model ?? 'unknown'}`, () => query(args));
        },
        async findMany({ model, args, query }) {
          return withDbRetry(`findMany:${model ?? 'unknown'}`, () => query(args));
        },
        async count({ model, args, query }) {
          return withDbRetry(`count:${model ?? 'unknown'}`, () => query(args));
        },
        async aggregate({ model, args, query }) {
          return withDbRetry(`aggregate:${model ?? 'unknown'}`, () => query(args));
        },
        async groupBy({ model, args, query }) {
          return withDbRetry(`groupBy:${model ?? 'unknown'}`, () => query(args));
        },
        async create({ model, args, query }) {
          const result = await withDbRetry(`create:${model ?? 'unknown'}`, () => query(args));
          invalidate('create', model);
          return result;
        },
        async createMany({ model, args, query }) {
          const result = await withDbRetry(`createMany:${model ?? 'unknown'}`, () => query(args));
          invalidate('createMany', model);
          return result;
        },
        async update({ model, args, query }) {
          const result = await withDbRetry(`update:${model ?? 'unknown'}`, () => query(args));
          invalidate('update', model);
          return result;
        },
        async updateMany({ model, args, query }) {
          const result = await withDbRetry(`updateMany:${model ?? 'unknown'}`, () => query(args));
          invalidate('updateMany', model);
          return result;
        },
        async delete({ model, args, query }) {
          const result = await withDbRetry(`delete:${model ?? 'unknown'}`, () => query(args));
          invalidate('delete', model);
          return result;
        },
        async deleteMany({ model, args, query }) {
          const result = await withDbRetry(`deleteMany:${model ?? 'unknown'}`, () => query(args));
          invalidate('deleteMany', model);
          return result;
        },
        async upsert({ model, args, query }) {
          const result = await withDbRetry(`upsert:${model ?? 'unknown'}`, () => query(args));
          invalidate('upsert', model);
          return result;
        },
      },
    },
  }) as unknown as PrismaClient;

  return extended;
}

export function isTransientDbError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  if (code && ['P1001', 'P1002', 'P1008', 'P1017', 'P2024', 'P2034'].includes(code)) return true;
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /connection|timeout|ECONNRESET|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|terminat|could not connect|pool|socket hang up|server closed/i.test(message);
}

export const MAX_DB_RETRIES = 2;

export async function withDbRetry<T>(operation: string, run: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= MAX_DB_RETRIES; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      lastError = error;
      if (attempt === MAX_DB_RETRIES || !isTransientDbError(error)) {
        recordDbError(error, { operation, attempt: attempt + 1 });
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
    }
  }
  throw lastError;
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/** One client per Node process (tests, scripts, next dev, Vercel). */
function nodeClient(): PrismaClient {
  if (!globalForPrisma.prisma) globalForPrisma.prisma = buildClient();
  return globalForPrisma.prisma;
}

/**
 * On Cloudflare Workers a client (and its pg pool) must not be shared between
 * requests. React's `cache` makes one client per request; the Worker isolate
 * creates a fresh connection pool for the next request.
 */
const requestClient = cache(() => buildClient());

function currentClient(): PrismaClient {
  return isCloudflareWorker() ? requestClient() : nodeClient();
}

/**
 * Lazy proxy so existing `prisma.model.method()` call sites stay unchanged
 * while the real client is created per request on Cloudflare Workers.
 */
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = currentClient();
    const value = Reflect.get(client as object, prop, client);
    return typeof value === 'function' ? value.bind(client) : value;
  },
  has(_target, prop) {
    return prop in (currentClient() as object);
  },
});
