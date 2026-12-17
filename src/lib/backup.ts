import { mkdir, readdir, readFile, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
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
  'manufacturer', 'supplier', 'customer', 'salesChannel', 'product', 'productVariant', 'inventoryBalance', 'barcode',
  'integrationConfig', 'setting', 'partner', 'bankAccount', 'order', 'orderItem', 'purchase', 'purchaseItem',
  'shipment', 'return', 'returnItem', 'inventoryMovement', 'stockCount', 'stockCountItem', 'auditLog', 'investment',
  'expense', 'bankTransfer', 'orderMoney', 'codSettlement', 'recurringExpense', 'importantContact', 'companyDocument',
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
  await writeFile(path.join(dir, fileName), JSON.stringify(payload), 'utf8');
  return {
    fileName,
    createdAt,
    sizeBytes: Buffer.byteLength(JSON.stringify(payload)),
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
  let payload: BackupFile;
  try {
    payload = JSON.parse(raw) as BackupFile;
  } catch {
    throw new ApiError(422, 'The backup file is not valid JSON.', 'INVALID_BACKUP');
  }
  if (!payload || payload.version !== 1 || !payload.tables || typeof payload.tables !== 'object') {
    throw new ApiError(422, 'The backup file is not a Zivbelle backup.', 'INVALID_BACKUP');
  }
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
