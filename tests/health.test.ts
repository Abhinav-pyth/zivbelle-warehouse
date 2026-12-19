import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { APP_VERSION } from '@/lib/version';
import { GET as health } from '@/app/api/health/route';

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('health endpoint', () => {
  it('returns 200 with status, database and timing fields when the database is reachable', async () => {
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
  });

  it('returns 503 and logs a structured error when the database is unreachable', async () => {
    vi.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('database down') as never);
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => undefined);

    const response = await health();
    expect(response.status).toBe(503);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.status).toBe('error');
    expect(body.database).toBe('unreachable');
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls[0][0]).toBe('health check failed: database unreachable');
    expect(errorSpy.mock.calls[0][1]).toMatchObject({ error: expect.any(Error) });
  });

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
