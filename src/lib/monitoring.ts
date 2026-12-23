import { logger } from './logger';

export type MetricKind = 'counter' | 'timing';

export interface MetricSample {
  name: string;
  value: number;
  at: string;
  labels?: Record<string, string>;
}

export interface MonitoringEvent {
  id: string;
  type: string;
  level: 'info' | 'warn' | 'error';
  message: string;
  at: string;
  requestId?: string;
  correlationId?: string;
  details?: Record<string, unknown>;
}

const MAX_EVENTS = 200;
const MAX_TIMINGS = 500;
const events: MonitoringEvent[] = [];
const timings: MetricSample[] = [];
const counters = new Map<string, number>();

function now() { return new Date().toISOString(); }
function pushEvent(event: MonitoringEvent) {
  events.unshift(event);
  if (events.length > MAX_EVENTS) events.length = MAX_EVENTS;
}
function pushTiming(sample: MetricSample) {
  timings.unshift(sample);
  if (timings.length > MAX_TIMINGS) timings.length = MAX_TIMINGS;
}

export function recordCounter(name: string, amount = 1, labels?: Record<string, string>) {
  const key = labels ? `${name}:${JSON.stringify(labels)}` : name;
  counters.set(key, (counters.get(key) ?? 0) + amount);
  pushEvent({ id: globalThis.crypto.randomUUID(), type: name, level: 'info', message: `${name} +${amount}`, at: now(), details: labels });
}

export function recordTiming(name: string, durationMs: number, labels?: Record<string, string>) {
  pushTiming({ name, value: durationMs, at: now(), labels });
  if (durationMs >= 1000) {
    pushEvent({ id: globalThis.crypto.randomUUID(), type: 'slow_operation', level: 'warn', message: `${name} took ${Math.round(durationMs)}ms`, at: now(), details: { durationMs, ...labels } });
  }
}

export function recordRequest(method: string, path: string, statusCode: number, durationMs: number, requestId?: string) {
  recordTiming('api.response_time', durationMs, { method, path, status: String(statusCode) });
  if (statusCode >= 400) {
    pushEvent({ id: requestId ?? globalThis.crypto.randomUUID(), type: 'failed_request', level: statusCode >= 500 ? 'error' : 'warn', message: `${method} ${path} returned ${statusCode}`, at: now(), requestId, details: { statusCode, durationMs } });
  }
}

export function recordDbQuery(model: string | undefined, action: string, durationMs: number, query?: string) {
  const name = `db.${model ?? 'raw'}.${action}`;
  recordTiming('db.query_duration', durationMs, { model: model ?? 'raw', action });
  if (durationMs >= 200) {
    pushEvent({ id: globalThis.crypto.randomUUID(), type: 'slow_query', level: 'warn', message: `${name} took ${Math.round(durationMs)}ms`, at: now(), details: { durationMs, query: query ? query.slice(0, 200) : undefined } });
  }
}

export function recordFailedAuth(reason: string, details?: Record<string, unknown>) {
  recordCounter('auth.failed', 1, { reason });
  pushEvent({ id: globalThis.crypto.randomUUID(), type: 'failed_auth', level: 'warn', message: `Authentication failed: ${reason}`, at: now(), details: sanitize(details) });
}

export function recordBarcodeJob(result: { successful: number; failed: number; total: number; durationMs: number }) {
  recordCounter('barcode.jobs', 1);
  recordTiming('barcode.job_duration', result.durationMs, { total: String(result.total) });
  if (result.failed > 0) {
    pushEvent({ id: globalThis.crypto.randomUUID(), type: 'barcode_job', level: 'warn', message: `Barcode job finished with ${result.failed} failures`, at: now(), details: result });
  } else {
    pushEvent({ id: globalThis.crypto.randomUUID(), type: 'barcode_job', level: 'info', message: `Barcode job finished: ${result.successful}/${result.total}`, at: now(), details: result });
  }
}

export function recordMarketplaceSync(status: 'success' | 'error', details?: Record<string, unknown>, durationMs?: number) {
  recordCounter('marketplace.sync', 1, { status });
  if (durationMs !== undefined) recordTiming('marketplace.sync_duration', durationMs);
  pushEvent({ id: globalThis.crypto.randomUUID(), type: 'marketplace_sync', level: status === 'success' ? 'info' : 'error', message: `Marketplace sync ${status}`, at: now(), details: sanitize(details) });
  (globalThis as Record<string, unknown>).__lastMarketplaceSync = { status, at: now(), details: sanitize(details) };
}

export function recordBackupJob(status: 'success' | 'error', details?: Record<string, unknown>, durationMs?: number) {
  recordCounter('backup.jobs', 1, { status });
  if (durationMs !== undefined) recordTiming('backup.job_duration', durationMs);
  pushEvent({ id: globalThis.crypto.randomUUID(), type: 'backup_job', level: status === 'success' ? 'info' : 'error', message: `Backup job ${status}`, at: now(), details: sanitize(details) });
  (globalThis as Record<string, unknown>).__lastBackupJob = { status, at: now(), details: sanitize(details) };
}

export function recordMigrationStatus(status: 'ready' | 'pending' | 'error', details?: Record<string, unknown>) {
  pushEvent({ id: globalThis.crypto.randomUUID(), type: 'migration_status', level: status === 'error' ? 'error' : 'info', message: `Migration status: ${status}`, at: now(), details: sanitize(details) });
  (globalThis as Record<string, unknown>).__migrationStatus = { status, at: now(), details: sanitize(details) };
}

export function recordDbError(error: unknown, context?: Record<string, unknown>) {
  const code = (error as { code?: string } | null)?.code;
  const message = error instanceof Error ? error.message : String(error ?? 'unknown database error');
  pushEvent({ id: globalThis.crypto.randomUUID(), type: 'db_error', level: 'error', message: `Database error${code ? ` (${code})` : ''}: ${message}`, at: now(), details: sanitize({ code, ...context }) });
  logger.error('database error', { error, ...context });
}

export function getRecentDbErrorCount(minutes = 5): number {
  const cutoff = Date.now() - minutes * 60 * 1000;
  return events.filter((e) => e.type === 'db_error' && new Date(e.at).getTime() >= cutoff).length;
}

export function recordError(error: unknown, context?: Record<string, unknown>) {
  const message = error instanceof Error ? error.message : String(error);
  pushEvent({ id: globalThis.crypto.randomUUID(), type: 'application_error', level: 'error', message, at: now(), details: sanitize({ name: error instanceof Error ? error.name : undefined, ...context }) });
  logger.error('application error', { error, ...context });
}

export function getMonitoringSnapshot() {
  const g = globalThis as Record<string, unknown>;
  const lastBackup = g.__lastBackupJob ?? null;
  const lastSync = g.__lastMarketplaceSync ?? null;
  const migration = g.__migrationStatus ?? null;
  return {
    counters: Object.fromEntries(counters),
    timings: timings.slice(0, 50),
    events: events.slice(0, 50),
    lastBackup,
    lastSync,
    migration,
  };
}

function sanitize(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const input = value as Record<string, unknown>;
  const blocked = /password|token|secret|credential|sql|param|customer.*email|customer.*phone/i;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (blocked.test(k)) continue;
    if (typeof v === 'string' && v.length > 300) out[k] = `${v.slice(0, 300)}...`;
    else out[k] = v;
  }
  return out;
}

export function withMonitoring<T extends (...args: unknown[]) => Promise<unknown>>(name: string, handler: T): T {
  return (async (...args: unknown[]) => {
    const start = Date.now();
    try {
      const result = await handler(...args);
      recordTiming(`route.${name}`, Date.now() - start, { status: 'success' });
      return result;
    } catch (error) {
      recordTiming(`route.${name}`, Date.now() - start, { status: 'error' });
      recordError(error, { route: name });
      throw error;
    }
  }) as T;
}
