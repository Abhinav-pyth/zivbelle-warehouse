import { PrismaClient } from '@prisma/client';
import { PrismaD1 } from '@prisma/adapter-d1';
import { cache } from 'react';
import { CACHE_TAGS, dropCache } from './server-cache';
import { recordDbError, recordDbQuery } from './monitoring';

export function databaseUrl(raw = process.env.DATABASE_URL): string | undefined {
  if (!raw) return undefined;
  // SQLite / D1 local development uses a file: URL.
  if (raw.startsWith('file:')) return raw;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') return raw;
    if (process.env.VERCEL && !url.searchParams.has('connection_limit')) {
      url.searchParams.set('connection_limit', '3');
    }
    if (!url.searchParams.has('pool_timeout')) {
      url.searchParams.set('pool_timeout', '10');
    }
    if (!url.searchParams.has('connect_timeout')) {
      url.searchParams.set('connect_timeout', '10');
    }
    if (!url.searchParams.has('pgbouncer')) {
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

export function getD1Binding(): any {
  try {
    const mod = require('@opennextjs/cloudflare');
    const ctx = mod.getCloudflareContext?.({ async: false });
    return ctx?.env?.DB ?? null;
  } catch {
    return null;
  }
}

function buildClient(): PrismaClient {
  const url = databaseUrl();
  let adapter: any;
  if (isCloudflareWorker()) {
    const binding = getD1Binding();
    if (binding) adapter = new PrismaD1(binding);
  }
  const base = adapter
    ? new PrismaClient({ adapter, log: process.env.PRISMA_QUERY_LOG === '1' ? ['query', 'warn', 'error'] : (process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error']) })
    : new PrismaClient({ datasourceUrl: url, log: process.env.PRISMA_QUERY_LOG === '1' ? ['query', 'warn', 'error'] : (process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error']) });

  (base as unknown as { $on: (event: string, cb: (e: { target: string; duration: number; query: string }) => void) => void }).$on('query', (event) => {
    recordDbQuery(undefined, event.target, event.duration, event.query);
  });

  const dashboardModels = new Set([
    'Product', 'ProductVariant', 'InventoryBalance', 'Order', 'OrderItem', 'Return',
    'ReturnItem', 'CustomerFollowUp', 'Customer', 'Purchase', 'PurchaseItem',
    'InventoryMovement', 'Invoice', 'InvoicePayment', 'Expense',
  ]);

  const invalidate = (action: string, model: string | undefined) => {
    if (model && dashboardModels.has(model) && /^(create|update|delete|upsert)/.test(action)) {
      dropCache(CACHE_TAGS.dashboard);
    }
  };

  const extended = base.$extends({
    query: {
      $allModels: {
        async findUnique({ model, args, query }) { return withDbRetry(`findUnique:${model ?? 'unknown'}`, () => query(args)); },
        async findUniqueOrThrow({ model, args, query }) { return withDbRetry(`findUniqueOrThrow:${model ?? 'unknown'}`, () => query(args)); },
        async findFirst({ model, args, query }) { return withDbRetry(`findFirst:${model ?? 'unknown'}`, () => query(args)); },
        async findFirstOrThrow({ model, args, query }) { return withDbRetry(`findFirstOrThrow:${model ?? 'unknown'}`, () => query(args)); },
        async findMany({ model, args, query }) { return withDbRetry(`findMany:${model ?? 'unknown'}`, () => query(args)); },
        async count({ model, args, query }) { return withDbRetry(`count:${model ?? 'unknown'}`, () => query(args)); },
        async aggregate({ model, args, query }) { return withDbRetry(`aggregate:${model ?? 'unknown'}`, () => query(args)); },
        async groupBy({ model, args, query }) { return withDbRetry(`groupBy:${model ?? 'unknown'}`, () => query(args)); },
        async create({ model, args, query }) { const result = await withDbRetry(`create:${model ?? 'unknown'}`, () => query(args)); invalidate('create', model); return result; },
        async createMany({ model, args, query }) { const result = await withDbRetry(`createMany:${model ?? 'unknown'}`, () => query(args)); invalidate('createMany', model); return result; },
        async update({ model, args, query }) { const result = await withDbRetry(`update:${model ?? 'unknown'}`, () => query(args)); invalidate('update', model); return result; },
        async updateMany({ model, args, query }) { const result = await withDbRetry(`updateMany:${model ?? 'unknown'}`, () => query(args)); invalidate('updateMany', model); return result; },
        async delete({ model, args, query }) { const result = await withDbRetry(`delete:${model ?? 'unknown'}`, () => query(args)); invalidate('delete', model); return result; },
        async deleteMany({ model, args, query }) { const result = await withDbRetry(`deleteMany:${model ?? 'unknown'}`, () => query(args)); invalidate('deleteMany', model); return result; },
        async upsert({ model, args, query }) { const result = await withDbRetry(`upsert:${model ?? 'unknown'}`, () => query(args)); invalidate('upsert', model); return result; },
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

function nodeClient(): PrismaClient {
  if (!globalForPrisma.prisma) globalForPrisma.prisma = buildClient();
  return globalForPrisma.prisma;
}

const requestClient = cache(() => buildClient());

function currentClient(): PrismaClient {
  return isCloudflareWorker() ? requestClient() : nodeClient();
}

// Cache bound methods per underlying client so the same function instance is
// returned across accesses. This keeps vi.spyOn / mock identities stable in tests.
const boundMethodCache = new WeakMap<object, Map<string | symbol, { underlying: unknown; bound: unknown }>>();
function cachedBound(client: object, prop: string | symbol): unknown {
  let cache = boundMethodCache.get(client);
  if (!cache) {
    cache = new Map();
    boundMethodCache.set(client, cache);
  }
  const underlying = Reflect.get(client, prop, client);
  const entry = cache.get(prop);
  if (entry && entry.underlying === underlying) {
    return entry.bound;
  }
  let bound: unknown = typeof underlying === 'function' ? (underlying as Function).bind(client) : underlying;
  // Preserve spy/mock identity so Vitest matchers (toHaveBeenCalled etc.) work
  // on the bound function returned by the proxy.
  const u = underlying as { mock?: unknown } | null;
  if (u && u.mock && bound && typeof bound === 'function') {
    (bound as { mock?: unknown }).mock = u.mock;
  }
  cache.set(prop, { underlying, bound });
  return bound;
}

const prismaProxy = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = currentClient() as object;
    return cachedBound(client, prop);
  },
  has(_target, prop) {
    return prop in (currentClient() as object);
  },
  getOwnPropertyDescriptor(_target, prop) {
    const client = currentClient() as object;
    const desc = Object.getOwnPropertyDescriptor(client, prop);
    if (desc) return desc;
    return Object.getOwnPropertyDescriptor(Object.getPrototypeOf(client), prop);
  },
  set(_target, prop, value) {
    const client = currentClient() as unknown as Record<string | symbol, unknown>;
    client[prop] = value;
    return true;
  },
  defineProperty(_target, prop, descriptor) {
    const client = currentClient() as unknown as object;
    try {
      Object.defineProperty(client, prop, descriptor);
      return true;
    } catch {
      return false;
    }
  },
});

// In Node (tests, scripts) use the underlying client directly so that
// vi.spyOn and other mock tooling work on the real object. In Workers keep
// the proxy for per-request client caching.
export const prisma: PrismaClient = isCloudflareWorker() ? prismaProxy : nodeClient();
