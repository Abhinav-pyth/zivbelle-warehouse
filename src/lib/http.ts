import { NextResponse } from 'next/server';
import { ZodError, type ZodIssue } from 'zod';
import { logger } from './logger';
import { recordError } from './monitoring';

// Zod default messages that are not clear enough for end users.
const ZOD_DEFAULT_MESSAGE = /^(Required$|Invalid( |$)|Expected .+, received .+|String must contain |Number must be |Array must contain |Unrecognized key)/;

const FIELD_LABELS: Record<string, string> = {
  id: 'ID', sku: 'SKU', mrp: 'MRP', hsnCode: 'HSN code', gstRate: 'GST rate', gstin: 'GSTIN',
  upiId: 'UPI ID', bankIfsc: 'Bank IFSC', awbNumber: 'AWB number',
};

function fieldLabel(path: (string | number)[]): string {
  const key = [...path].reverse().find((part): part is string => typeof part === 'string');
  if (!key) return '';
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[\s_-]+/).filter(Boolean);
  return words.map((word) => FIELD_LABELS[word] ?? word.toLowerCase()).join(' ');
}

/** Turn raw Zod default messages into short, plain messages. Custom messages are kept. */
export function friendlyZodMessage(issue: ZodIssue): string {
  if (!ZOD_DEFAULT_MESSAGE.test(issue.message)) return issue.message;
  const field = fieldLabel(issue.path);
  switch (issue.code) {
    case 'invalid_type':
      if (issue.received === 'undefined') return field ? `The ${field} field is required.` : 'Some required information is missing.';
      return field ? `The ${field} field is not valid.` : 'The request contains an invalid value.';
    case 'too_small': {
      if (issue.type === 'string') return `The ${field || 'text'} field must be at least ${issue.minimum} ${issue.minimum === 1 ? 'character' : 'characters'}.`;
      if (issue.type === 'array') return `Select at least ${issue.minimum} ${issue.minimum === 1 ? 'item' : 'items'}${field ? ` for the ${field} list` : ''}.`;
      return `The ${field || 'value'} field must be at least ${issue.minimum}.`;
    }
    case 'too_big': {
      if (issue.type === 'string') return `The ${field || 'text'} field must be ${issue.maximum} ${issue.maximum === 1 ? 'character' : 'characters'} or fewer.`;
      if (issue.type === 'array') return `Select no more than ${issue.maximum} ${issue.maximum === 1 ? 'item' : 'items'}${field ? ` for the ${field} list` : ''}.`;
      return `The ${field || 'value'} field must be ${issue.maximum} or less.`;
    }
    case 'invalid_string':
      if (issue.validation === 'email') return `Enter a valid email address${field ? ` in the ${field} field` : ''}.`;
      if (issue.validation === 'url') return `Enter a valid link${field ? ` in the ${field} field` : ''}.`;
      return field ? `The ${field} field has an invalid format.` : 'A value has an invalid format.';
    case 'invalid_enum_value':
    case 'invalid_literal':
      return field ? `Select a valid option for the ${field} field.` : 'Select a valid option.';
    case 'unrecognized_keys':
      return 'The request contains an unexpected field.';
    default:
      return field ? `The ${field} field is not valid.` : 'The request contains an invalid value.';
  }
}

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
    const messages = error.issues.map((i) => friendlyZodMessage(i));
    return NextResponse.json(
      {
        error: messages[0] || 'Check the form and try again.',
        code: 'VALIDATION_ERROR',
        details: error.issues.map((i, index) => ({ path: i.path.join('.'), message: messages[index] })),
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
