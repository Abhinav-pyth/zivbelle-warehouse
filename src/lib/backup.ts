import { mkdir, readdir, readFile, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import { gunzipSync } from 'zlib';
import { prisma } from './db';
import { ApiError } from './http';
import { RECEIPT_NAME, receiptDir } from './accounts';

const BYTES_FIELDS = new Set(['data', 'labelPdf']);

function toBackupValue(value: unknown): unknown {
  if (value instanceof Uint8Array) return { __bytes: Buffer.from(value).toString('base64') };
  return value;
}

function fromBackupValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Uint8Array || Buffer.isBuffer(value)) return Buffer.from(value as Uint8Array);
  if (typeof value === 'string') return Buffer.from(value, 'base64');
  if (Array.isArray(value)) return Buffer.from(value as number[]);
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.__bytes === 'string') return Buffer.from(obj.__bytes, 'base64');
    if (obj.type === 'Buffer' && Array.isArray(obj.data)) return Buffer.from(obj.data as number[]);
    if (Object.keys(obj).every((k) => /^\\d+$/.test(k))) return Buffer.from(Object.values(obj) as number[]);
  }
  return value;
}

function toBackupRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  for (const key of BYTES_FIELDS) {
    if (key in out) out[key] = toBackupValue(out[key]);
  }
  return out;
}

function fromBackupRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  for (const key of BYTES_FIELDS) {
    if (key in out) out[key] = fromBackupValue(out[key]);
  }
  return out;
}

/** Tables in an order that satisfies foreign keys when rows are inserted. */
const BACKUP_MODELS = [
  'role', 'permission', 'rolePermission', 'user', 'category', 'colour', 'size', 'warehouse', 'warehouseLocation',
  'manufacturer', 'supplier', 'customer', 'customerFollowUp', 'salesChannel', 'product', 'productVariant', 'inventoryBalance', 'barcode',
  'integrationConfig', 'setting', 'partner', 'bankAccount', 'order', 'orderItem', 'purchase', 'purchaseItem',
  'shipment', 'return', 'returnItem', 'inventoryMovement', 'stockCount', 'stockCountItem', 'auditLog', 'investment',
  'expense', 'bankTransfer', 'orderMoney', 'codSettlement', 'recurringExpense', 'importantContact', 'companyDocument', 'fileAsset',
  'invoice', 'invoiceItem', 'invoicePayment',
];

const BACKUP_NAME = /^backup-[0-9TZ-]+\.json$/;

export function backupDir() {
  // On Vercel the project directory is read-only, so use the writable /tmp folder.
  // Backups there are ephemeral; use OneDrive upload or Neon backups for persistence.
  if (process.env.VERCEL === '1') {
    return path.join(os.tmpdir(), 'zivbelle-backups');
  }
  return path.join(process.cwd(), 'storage', 'backups');
}

function db() {
  return prisma as unknown as Record<string, { findMany: (args?: unknown) => Promise<Record<string, unknown>[]>; createMany: (args: unknown) => Promise<unknown> }>;
}

export interface BackupFile {
  version: 1;
  createdAt: string;
  tables: Record<string, Record<string, unknown>[]>;
  receipts: Record<string, string>;
}

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Uint8Array);
}

function decodeBytesStrict(value: unknown): Buffer | null {
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (typeof value === 'string') return BASE64.test(value) ? Buffer.from(value, 'base64') : null;
  if (Array.isArray(value) && value.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) return Buffer.from(value as number[]);
  if (isPlainObject(value)) {
    if (typeof value.__bytes === 'string') return BASE64.test(value.__bytes) ? Buffer.from(value.__bytes, 'base64') : null;
    if (value.type === 'Buffer' && Array.isArray(value.data)) return decodeBytesStrict(value.data);
  }
  return null;
}

function invalidBackup(message: string): never {
  throw new ApiError(422, `The backup file is not valid: ${message}`, 'INVALID_BACKUP');
}

/** Check the backup shape, rows and bytes before restore replaces any data. */
export function validateBackupPayload(payload: unknown): asserts payload is BackupFile {
  if (!isPlainObject(payload)) invalidBackup('missing version or tables.');
  if (payload.version !== 1 || !isPlainObject(payload.tables)) invalidBackup('missing version or tables.');
  if (typeof payload.createdAt !== 'string' || Number.isNaN(Date.parse(payload.createdAt))) {
    invalidBackup('missing or bad createdAt date.');
  }
  if (payload.receipts !== undefined && !isPlainObject(payload.receipts)) invalidBackup('receipts must be an object.');
  const receipts = (payload.receipts ?? {}) as Record<string, unknown>;
  for (const [name, value] of Object.entries(receipts)) {
    if (!RECEIPT_NAME.test(name)) invalidBackup(`bad receipt name "${name}".`);
    if (typeof value !== 'string' || !BASE64.test(value)) invalidBackup(`bad receipt data for "${name}".`);
  }
  const tables = payload.tables as Record<string, unknown[]>;
  const known = new Set(BACKUP_MODELS);
  for (const [table, rows] of Object.entries(tables)) {
    if (!known.has(table)) invalidBackup(`unknown table "${table}".`);
    if (!Array.isArray(rows)) invalidBackup(`table "${table}" must be a list of rows.`);
    rows.forEach((row, index) => {
      if (!isPlainObject(row)) invalidBackup(`row ${index + 1} of "${table}" is not an object.`);
    });
  }
  for (const table of ['role', 'user', 'warehouse', 'category']) {
    if (!Array.isArray(tables[table])) invalidBackup(`required table "${table}" is missing.`);
  }
  const rowsOf = (table: string) => (tables[table] ?? []) as Record<string, unknown>[];
  if (rowsOf('role').length === 0) invalidBackup('no roles found.');
  if (rowsOf('user').length === 0) invalidBackup('no users found.');
  for (const row of rowsOf('role')) {
    if (typeof row.code !== 'string' || !row.code) invalidBackup('role row has no code.');
  }
  for (const row of rowsOf('user')) {
    if (typeof row.email !== 'string' || !row.email) invalidBackup('user row has no email.');
    if (typeof row.passwordHash !== 'string' || !row.passwordHash) invalidBackup('user row has no password hash.');
    if (typeof row.roleId !== 'string' || !row.roleId) invalidBackup('user row has no role.');
  }
  for (const row of rowsOf('fileAsset')) {
    if (typeof row.fileName !== 'string' || !row.fileName) invalidBackup('file asset row has no file name.');
    if (typeof row.mimeType !== 'string' || !row.mimeType) invalidBackup('file asset row has no MIME type.');
    if (!Number.isInteger(row.sizeBytes) || (row.sizeBytes as number) < 0) invalidBackup('file asset row has a bad size.');
    const encoding = row.encoding === undefined ? 'raw' : row.encoding;
    if (encoding !== 'raw' && encoding !== 'gzip') invalidBackup(`file asset "${row.fileName}" has an unknown encoding.`);
    const bytes = decodeBytesStrict(row.data);
    if (!bytes) invalidBackup(`file asset "${row.fileName}" has bad data.`);
    try {
      const decoded = encoding === 'gzip' ? gunzipSync(bytes) : bytes;
      if (decoded.byteLength !== row.sizeBytes) invalidBackup(`file asset "${row.fileName}" size does not match its data.`);
    } catch {
      invalidBackup(`file asset "${row.fileName}" data is corrupt.`);
    }
  }
}

/** Write a full backup of the database and bill files to storage/backups. */
export async function createBackup() {
  const dir = backupDir();
  await mkdir(dir, { recursive: true });
  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const model of BACKUP_MODELS) {
    const rows = await db()[model].findMany();
    tables[model] = rows.map((row) => toBackupRow(row));
  }
  const receipts: Record<string, string> = {};
  try {
    for (const name of await readdir(receiptDir())) {
      if (!RECEIPT_NAME.test(name)) continue;
      receipts[name] = (await readFile(path.join(receiptDir(), name))).toString('base64');
    }
  } catch {
    // No receipts folder yet.
  }
  const createdAt = new Date().toISOString();
  const payload: BackupFile = { version: 1, createdAt, tables, receipts };
  const fileName = `backup-${createdAt.replace(/[:.]/g, '-')}.json`;
  const json = JSON.stringify(payload);
  await writeFile(path.join(dir, fileName), json, 'utf8');
  return {
    fileName,
    createdAt,
    sizeBytes: Buffer.byteLength(json),
    rows: Object.values(tables).reduce((s, rows) => s + rows.length, 0),
    receiptFiles: Object.keys(receipts).length,
  };
}

export async function listBackups() {
  try {
    const names = (await readdir(backupDir())).filter((n) => BACKUP_NAME.test(n)).sort().reverse();
    return names;
  } catch {
    return [];
  }
}

export function readBackupFile(fileName: string) {
  if (!BACKUP_NAME.test(fileName)) throw new ApiError(422, 'Backup file name is not valid.', 'INVALID_BACKUP_NAME');
  return readFile(path.join(backupDir(), fileName), 'utf8');
}

/** Replace all data with the contents of a backup. Bill files are restored too. */
export async function restoreBackup(raw: string) {
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    throw new ApiError(422, 'The backup file is not valid JSON.', 'INVALID_BACKUP');
  }
  validateBackupPayload(payload);
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  const list = tables.map((t) => `"${t.tablename.replace(/"/g, '""')}"`).join(', ');
  let restored = 0;
  await prisma.$transaction(async (tx) => {
    if (list) await tx.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
    for (const model of BACKUP_MODELS) {
      const rows = (payload.tables[model] ?? []).map((row) => fromBackupRow(row as Record<string, unknown>));
      if (!rows.length) continue;
      const delegate = (tx as unknown as Record<string, { createMany: (args: unknown) => Promise<unknown> }>)[model];
      await delegate.createMany({ data: rows as never[] });
      restored += rows.length;
    }
  }, { timeout: 120000 });
  const dir = receiptDir();
  await mkdir(dir, { recursive: true });
  let files = 0;
  for (const [name, base64] of Object.entries(payload.receipts ?? {})) {
    if (!RECEIPT_NAME.test(name)) continue;
    await writeFile(path.join(dir, name), Buffer.from(base64, 'base64'));
    files += 1;
  }
  return { rows: restored, receiptFiles: files, backupCreatedAt: payload.createdAt ?? null };
}
