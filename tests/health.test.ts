import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { APP_VERSION } from '@/lib/version';
import { EXPECTED_MIGRATIONS, REQUIRED_TABLES_AND_COLUMNS } from '@/lib/health';
import { GET as health } from '@/app/api/health/route';
import { GET as live } from '@/app/api/health/live/route';
import { GET as ready } from '@/app/api/health/ready/route';

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function sqlOf(args: unknown[]): string {
  const first = args[0] as { join?: (sep: string) => string } | undefined;
  return (first?.join?.('') ?? String(first ?? '')).toLowerCase();
}

function mockHealthy() {
  (vi.spyOn(prisma, "$queryRaw") as { mockImplementation: (fn: (...args: unknown[]) => unknown) => void }).mockImplementation(async (...args: unknown[]) => {
    const sql = sqlOf(args);
    if (sql.includes('_prisma_migrations')) {
      return EXPECTED_MIGRATIONS.map((m) => ({ migration_name: m }));
    }
    if (sql.includes('information_schema.columns')) {
      return REQUIRED_TABLES_AND_COLUMNS.map((r) => ({ table_name: r.table, column_name: r.column }));
    }
    return [{ ok: 1 }];
  });
}

describe('health endpoint - liveness', () => {
  it('returns 200 without touching the database', async () => {
    (vi.spyOn(prisma, "$queryRaw") as { mockImplementation: (fn: (...args: unknown[]) => unknown) => void }).mockImplementation(() => { throw new Error('database down'); });
    const response = await live();
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.status).toBe('ok');
    expect(body.liveness).toBe('ok');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
});

describe('health endpoint - readiness (healthy database)', () => {
  it('returns 200 with all check fields', async () => {
    mockHealthy();
    const response = await health();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.status).toBe('ok');
    expect(body.database).toBe('ok');
    expect(body.version).toBe(APP_VERSION);
    expect(typeof body.uptimeSeconds).toBe('number');
    expect(typeof body.responseTimeMs).toBe('number');
    expect(typeof body.time).toBe('string');
    expect(body.checks).toEqual({ database: 'ok', migrations: 'ok', schema: 'ok', dependencies: 'ok' });
  });
});

describe('health endpoint - database unavailable', () => {
  it('returns 503 and logs a structured error', async () => {
    (vi.spyOn(prisma, "$queryRaw") as { mockImplementation: (fn: (...args: unknown[]) => unknown) => void }).mockImplementation(() => { throw new Error('database down'); });
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => undefined);

    const response = await health();
    expect(response.status).toBe(503);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.status).toBe('error');
    expect(body.database).toBe('unreachable');
    expect((body.checks as Record<string, string>).database).toBe('error');
    expect(errorSpy).toHaveBeenCalled();
    expect(errorSpy.mock.calls[0][1]).toMatchObject({ check: 'database' });
  });

  it('liveness still returns 200 when the database is down', async () => {
    (vi.spyOn(prisma, "$queryRaw") as { mockImplementation: (fn: (...args: unknown[]) => unknown) => void }).mockImplementation(() => { throw new Error('database down'); });
    const liveResponse = await live();
    const readyResponse = await ready();
    expect(liveResponse.status).toBe(200);
    expect(readyResponse.status).toBe(503);
  });
});

describe('health endpoint - missing migration', () => {
  it('returns 503 with migrations check in error', async () => {
    (vi.spyOn(prisma, "$queryRaw") as { mockImplementation: (fn: (...args: unknown[]) => unknown) => void }).mockImplementation(async (...args: unknown[]) => {
      const sql = sqlOf(args);
      if (sql.includes('_prisma_migrations')) {
        return EXPECTED_MIGRATIONS.slice(1).map((m) => ({ migration_name: m })); // drop first
      }
      if (sql.includes('information_schema.columns')) {
        return REQUIRED_TABLES_AND_COLUMNS.map((r) => ({ table_name: r.table, column_name: r.column }));
      }
      return [{ ok: 1 }];
    });
    const response = await health();
    expect(response.status).toBe(503);
    const body = (await response.json()) as Record<string, unknown>;
    expect((body.checks as Record<string, string>).migrations).toBe('error');
  });
});

describe('health endpoint - missing critical table', () => {
  it('returns 503 with schema check in error', async () => {
    (vi.spyOn(prisma, "$queryRaw") as { mockImplementation: (fn: (...args: unknown[]) => unknown) => void }).mockImplementation(async (...args: unknown[]) => {
      const sql = sqlOf(args);
      if (sql.includes('_prisma_migrations')) {
        return EXPECTED_MIGRATIONS.map((m) => ({ migration_name: m }));
      }
      if (sql.includes('information_schema.columns')) {
        return REQUIRED_TABLES_AND_COLUMNS
          .filter((r) => r.table !== 'RateLimitBucket')
          .map((r) => ({ table_name: r.table, column_name: r.column }));
      }
      return [{ ok: 1 }];
    });
    const response = await health();
    expect(response.status).toBe(503);
    const body = (await response.json()) as Record<string, unknown>;
    expect((body.checks as Record<string, string>).schema).toBe('error');
  });
});

describe('health endpoint - missing critical column', () => {
  it('returns 503 with schema check in error', async () => {
    (vi.spyOn(prisma, "$queryRaw") as { mockImplementation: (fn: (...args: unknown[]) => unknown) => void }).mockImplementation(async (...args: unknown[]) => {
      const sql = sqlOf(args);
      if (sql.includes('_prisma_migrations')) {
        return EXPECTED_MIGRATIONS.map((m) => ({ migration_name: m }));
      }
      if (sql.includes('information_schema.columns')) {
        return REQUIRED_TABLES_AND_COLUMNS
          .filter((r) => !(r.table === 'User' && r.column === 'failedLoginAttempts'))
          .map((r) => ({ table_name: r.table, column_name: r.column }));
      }
      return [{ ok: 1 }];
    });
    const response = await health();
    expect(response.status).toBe(503);
    const body = (await response.json()) as Record<string, unknown>;
    expect((body.checks as Record<string, string>).schema).toBe('error');
  });
});

describe('health endpoint - logger', () => {
  it('logger writes errors as structured JSON with error details', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    logger.error('test failure', { error: new Error('boom'), requestId: 'req-1' });
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const parsed = JSON.parse(errorSpy.mock.calls[0][0] as string) as {
      time: string;
      level: string;
      message: string;
      meta: { requestId: string; error: { name: string; message: string } };
    };
    expect(parsed.level).toBe('error');
    expect(parsed.message).toBe('test failure');
    expect(parsed.meta.requestId).toBe('req-1');
    expect(parsed.meta.error.name).toBe('Error');
    expect(parsed.meta.error.message).toBe('boom');
  });
});
