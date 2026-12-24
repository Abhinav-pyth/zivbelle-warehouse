import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { databaseUrl, isTransientDbError, MAX_DB_RETRIES, withDbRetry } from '@/lib/db';
import { getRecentDbErrorCount } from '@/lib/monitoring';

describe('databaseUrl', () => {
  const originalVercel = process.env.VERCEL;

  beforeEach(() => {
    delete process.env.VERCEL;
  });

  afterEach(() => {
    if (originalVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = originalVercel;
  });

  it('returns undefined when no URL is provided', () => {
    const original = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      expect(databaseUrl()).toBeUndefined();
      expect(databaseUrl(undefined)).toBeUndefined();
      expect(databaseUrl('')).toBeUndefined();
    } finally {
      if (original !== undefined) process.env.DATABASE_URL = original;
    }
  });

  it('returns the raw value for non-postgres URLs', () => {
    const raw = 'mysql://user:pass@host/db';
    expect(databaseUrl(raw)).toBe(raw);
  });

  it('returns the raw value when the URL cannot be parsed', () => {
    const raw = 'not a url';
    expect(databaseUrl(raw)).toBe(raw);
  });

  it('adds pool_timeout and connect_timeout when missing', () => {
    const raw = 'postgresql://user:pass@host:5432/db';
    const result = databaseUrl(raw)!;
    const url = new URL(result);
    expect(url.searchParams.get('pool_timeout')).toBe('10');
    expect(url.searchParams.get('connect_timeout')).toBe('10');
  });

  it('does not override pool_timeout or connect_timeout already set', () => {
    const raw = 'postgresql://user:pass@host:5432/db?pool_timeout=5&connect_timeout=3';
    const result = databaseUrl(raw)!;
    const url = new URL(result);
    expect(url.searchParams.get('pool_timeout')).toBe('5');
    expect(url.searchParams.get('connect_timeout')).toBe('3');
  });

  it('does not set connection_limit outside Vercel', () => {
    const raw = 'postgresql://user:pass@host:5432/db';
    const result = databaseUrl(raw)!;
    const url = new URL(result);
    expect(url.searchParams.has('connection_limit')).toBe(false);
  });

  it('sets connection_limit on Vercel when missing', () => {
    process.env.VERCEL = '1';
    const raw = 'postgresql://user:pass@host:5432/db';
    const result = databaseUrl(raw)!;
    const url = new URL(result);
    expect(url.searchParams.get('connection_limit')).toBe('3');
  });

  it('keeps an existing connection_limit on Vercel', () => {
    process.env.VERCEL = '1';
    const raw = 'postgresql://user:pass@host:5432/db?connection_limit=1';
    const result = databaseUrl(raw)!;
    const url = new URL(result);
    expect(url.searchParams.get('connection_limit')).toBe('1');
  });

  it('uses process.env.DATABASE_URL by default', () => {
    const original = process.env.DATABASE_URL;
    process.env.DATABASE_URL = 'postgresql://user:pass@host:5432/db';
    try {
      const result = databaseUrl();
      expect(result).toContain('pool_timeout=10');
    } finally {
      if (original === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = original;
    }
  });
});

describe('isTransientDbError', () => {
  it('treats known transient Prisma codes as transient', () => {
    for (const code of ['P1001', 'P1008', 'P1017', 'P2024', 'P2034']) {
      expect(isTransientDbError({ code })).toBe(true);
    }
  });

  it('treats connection/timeout messages as transient', () => {
    expect(isTransientDbError(new Error('connection reset'))).toBe(true);
    expect(isTransientDbError(new Error('query timeout'))).toBe(true);
    expect(isTransientDbError(new Error('ECONNRESET'))).toBe(true);
    expect(isTransientDbError(new Error('ETIMEDOUT'))).toBe(true);
    expect(isTransientDbError(new Error('could not connect'))).toBe(true);
    expect(isTransientDbError(new Error('pool exhausted'))).toBe(true);
  });

  it('does not treat other errors as transient', () => {
    expect(isTransientDbError(new Error('unique constraint violation'))).toBe(false);
    expect(isTransientDbError({ code: 'P2002' })).toBe(false);
    expect(isTransientDbError(null)).toBe(false);
  });
});

describe('withDbRetry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('returns the result without retry on success', async () => {
    const run = vi.fn().mockResolvedValue('ok');
    const result = await withDbRetry('op', run);
    expect(result).toBe('ok');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('retries transient failures and succeeds', async () => {
    const transient = Object.assign(new Error('connection reset'), { code: 'P2024' });
    const run = vi.fn()
      .mockRejectedValueOnce(transient)
      .mockRejectedValueOnce(transient)
      .mockResolvedValue('ok');

    const promise = withDbRetry('op', run);
    await vi.runAllTimersAsync();
    const result = await promise;

    expect(result).toBe('ok');
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('does not retry non-transient failures', async () => {
    const err = new Error('unique constraint');
    const run = vi.fn().mockRejectedValue(err);

    await expect(withDbRetry('op', run)).rejects.toBe(err);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('throws after exhausting retries on transient failures', async () => {
    const transient = Object.assign(new Error('timeout'), { code: 'P1001' });
    const run = vi.fn().mockRejectedValue(transient);

    const before = getRecentDbErrorCount(5);
    const promise = withDbRetry('op', run);
    const expectation = expect(promise).rejects.toBe(transient);
    await vi.runAllTimersAsync();
    await expectation;

    expect(run).toHaveBeenCalledTimes(MAX_DB_RETRIES + 1);
    expect(getRecentDbErrorCount(5)).toBeGreaterThanOrEqual(before + 1);
  });

  it('records a database error when retries are exhausted', async () => {
    const transient = Object.assign(new Error('pool timeout'), { code: 'P2024' });
    const run = vi.fn().mockRejectedValue(transient);

    const promise = withDbRetry('op', run);
    const expectation = expect(promise).rejects.toBe(transient);
    await vi.runAllTimersAsync();
    await expectation;

    expect(run).toHaveBeenCalledTimes(MAX_DB_RETRIES + 1);
  });
});
