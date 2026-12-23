import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { logger } from './logger';
import { recordError } from './monitoring';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, message: string, code = 'ERROR', details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function jsonError(error: unknown) {
  if (error instanceof ApiError) {
    return NextResponse.json(
      { error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) },
      { status: error.status },
    );
  }
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: error.issues[0]?.message || 'Validation failed',
        code: 'VALIDATION_ERROR',
        details: error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
      { status: 422 },
    );
  }
  // Prisma known request errors
  const e = error as { code?: string; meta?: { target?: unknown; cause?: unknown }; message?: string };
  if (e?.code === 'P2002') {
    return NextResponse.json(
      { error: 'A record with this unique value already exists.', code: 'DUPLICATE', details: e.meta?.target },
      { status: 409 },
    );
  }
  if (e?.code === 'P2025') {
    return NextResponse.json({ error: 'Record not found.', code: 'NOT_FOUND' }, { status: 404 });
  }
  if (e?.code === 'P2003') {
    return NextResponse.json({ error: 'This record is in use and cannot be changed.', code: 'IN_USE' }, { status: 409 });
  }
  if (e?.code === 'P2034' || (typeof e?.message === 'string' && /deadlock|write conflict|could not serialize/i.test(e.message))) {
    return NextResponse.json(
      { error: 'The operation conflicted with another update. Please try again.', code: 'CONFLICT' },
      { status: 409 },
    );
  }
  logger.error('unhandled api error', { error });
  recordError(error, { source: 'api' });
  return NextResponse.json({ error: 'Internal server error', code: 'INTERNAL' }, { status: 500 });
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ApiError(400, 'Request body must be valid JSON.', 'BAD_JSON');
  }
}

/** CSRF guard for cookie-authenticated state-changing requests. */
export function assertSameOrigin(request: Request) {
  const method = request.method.toUpperCase();
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return;
  const origin = request.headers.get('origin');
  if (!origin) return; // non-browser clients and server-to-server calls
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  let originHost = '';
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new ApiError(403, 'Invalid request origin.', 'CSRF');
  }
  if (!host || originHost !== host) {
    throw new ApiError(403, 'Cross-site request rejected.', 'CSRF');
  }
}

export function clientIp(request: Request) {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.headers.get('x-real-ip') ?? 'local';
}

export function parseSearchParams(url: string) {
  const { searchParams } = new URL(url);
  return {
    searchParams,
    get: (key: string, fallback = '') => searchParams.get(key) ?? fallback,
    int: (key: string, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER) => {
      const value = searchParams.get(key);
      if (value === null || value.trim() === '') return fallback;
      const raw = Number(value);
      if (!Number.isFinite(raw)) return fallback;
      return Math.min(max, Math.max(min, Math.trunc(raw)));
    },
  };
}
