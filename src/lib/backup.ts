import { mkdir, readdir, readFile, writeFile, unlink } from 'fs/promises';
import path from 'path';
import { gunzipSync } from 'zlib';
import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { getD1Binding, prisma } from './db';
import { ApiError } from './http';
import { RECEIPT_NAME, receiptDir } from './accounts';
import { APP_VERSION } from './version';
import { backupR2Key, deleteFromR2, downloadFromR2, listBackupsInR2, r2Available, r2KeyFor, uploadToR2 } from './r2-storage';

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

async function inlineCompanyDocumentBytes(rows: Record<string, unknown>[]): Promise<void> {
  for (const row of rows) {
    if (row.storage !== 'r2' || !row.r2Key || row.data) continue;
    try {
      const bytes = await downloadFromR2(String(row.r2Key));
      if (bytes) row.data = bytes;
    } catch {
      // Keep the backup going when one object cannot be read.
    }
  }
}

async function inlineFileAssetBytes(rows: Record<string, unknown>[]): Promise<void> {
  for (const row of rows) {
    if (row.storage !== 'r2' || !row.r2Key || row.data) continue;
    try {
      const bytes = await downloadFromR2(String(row.r2Key));
      if (bytes) row.data = bytes;
    } catch {
      // Keep the backup going when one object cannot be read.
    }
  }
}

async function prepareCompanyDocumentRestore(rows: Record<string, unknown>[]): Promise<Record<string, unknown>[]> {
  let r2Ready = false;
  try {
    r2Ready = await r2Available();
  } catch {
    r2Ready = false;
  }
  const out: Record<string, unknown>[] = [];
  for (const source of rows) {
    const row = fromBackupRow(source);
    const storage = row.storage === 'r2' ? 'r2' : 'db';
    const rawData = row.data;
    const bytes = rawData instanceof Uint8Array ? Buffer.from(rawData) : null;
    const fileName = typeof row.fileName === 'string' ? row.fileName : 'document';
    const mimeType = typeof row.mimeType === 'string' ? row.mimeType : 'application/octet-stream';
    const existingKey = typeof row.r2Key === 'string' && row.r2Key ? row.r2Key : null;
    if (storage === 'r2' && bytes && bytes.length > 0) {
      if (r2Ready) {
        const key = existingKey ?? r2KeyFor(fileName, 'documents');
        await uploadToR2(key, new Uint8Array(bytes), mimeType);
        out.push({ ...row, data: null, storage: 'r2', r2Key: key });
      } else {
        out.push({ ...row, data: bytes, storage: 'db', r2Key: null });
      }
    } else if (storage === 'r2') {
      out.push({ ...row, data: null, storage: 'r2', r2Key: existingKey });
    } else {
      out.push({ ...row, data: bytes ?? null, storage: 'db', r2Key: null });
    }
  }
  return out;
}

async function prepareFileAssetRestore(rows: Record<string, unknown>[]): Promise<Record<string, unknown>[]> {
  let r2Ready = false;
  try {
    r2Ready = await r2Available();
  } catch {
    r2Ready = false;
  }
  const out: Record<string, unknown>[] = [];
  for (const source of rows) {
    const row = fromBackupRow(source);
    const storage = row.storage === 'r2' ? 'r2' : 'db';
    const rawData = row.data;
    const bytes = rawData instanceof Uint8Array ? Buffer.from(rawData) : null;
    const fileName = typeof row.fileName === 'string' ? row.fileName : 'file';
    const mimeType = typeof row.mimeType === 'string' ? row.mimeType : 'application/octet-stream';
    const existingKey = typeof row.r2Key === 'string' && row.r2Key ? row.r2Key : null;
    if (storage === 'r2' && bytes && bytes.length > 0) {
      if (r2Ready) {
        const key = existingKey ?? r2KeyFor(fileName);
        await uploadToR2(key, new Uint8Array(bytes), mimeType);
        out.push({ ...row, data: null, storage: 'r2', r2Key: key });
      } else {
        out.push({ ...row, data: bytes, storage: 'db', r2Key: null });
      }
    } else if (storage === 'r2') {
      out.push({ ...row, data: null, storage: 'r2', r2Key: existingKey });
    } else {
      out.push({ ...row, data: bytes ?? null, storage: 'db', r2Key: null });
    }
  }
  return out;
}

/** Tables in an order that satisfies foreign keys when rows are inserted. */
export const BACKUP_MODELS = [
  'role', 'permission', 'rolePermission', 'user', 'recoveryCode', 'twoFactorChallenge', 'session', 'rateLimitBucket',
  'category', 'colour', 'size', 'warehouse', 'warehouseLocation',
  'manufacturer', 'supplier', 'customer', 'customerFollowUp', 'salesChannel', 'product', 'productVariant', 'inventoryBalance', 'barcode',
  'integrationConfig', 'setting', 'partner', 'bankAccount', 'order', 'orderItem', 'purchaseOrder', 'purchase', 'purchaseItem', 'purchaseOrderItem',
  'shipment', 'return', 'returnItem', 'inventoryMovement', 'stockCount', 'stockCountItem', 'auditLog', 'investment',
  'expense', 'bankTransfer', 'orderMoney', 'codSettlement', 'recurringExpense', 'importantContact', 'companyDocument', 'fileAsset',
  'invoice', 'invoiceItem', 'invoicePayment', 'scanIdempotency',
  'qrCode', 'qrCodeScan',
];

export const BACKUP_NAME = /^backup-[0-9TZ-]+\.json$/;

export const LEDGER_TRIGGERS = ['InventoryMovement_no_update', 'InventoryMovement_no_delete'] as const;

/** SQL that adds the append-only ledger guards again after a verified restore. */
export function ledgerTriggerSql(): string[] {
  return [
    `CREATE TRIGGER IF NOT EXISTS "InventoryMovement_no_update" BEFORE UPDATE ON "InventoryMovement" BEGIN SELECT RAISE(ABORT, 'InventoryMovement is append-only and cannot be updated'); END`,
    `CREATE TRIGGER IF NOT EXISTS "InventoryMovement_no_delete" BEFORE DELETE ON "InventoryMovement" BEGIN SELECT RAISE(ABORT, 'InventoryMovement is append-only and cannot be deleted'); END`,
  ];
}

export function isEphemeralStorage(): boolean {
  if (process.env.VERCEL === '1') return true;
  return typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';
}

export function backupDir() {
  if (isEphemeralStorage()) {
    // Use the temp root only on serverless hosts; building the path from env
    // keeps local temp files out of Next.js server file tracing.
    const root = (process.env.VERCEL && process.env.TMPDIR?.trim()) || '/tmp';
    return path.join(root, 'zivbelle-backups');
  }
  return path.join(process.cwd(), 'storage', 'backups');
}

export interface BackupManifest {
  version: 1;
  createdAt: string;
  appVersion: string;
  checksum: string;
  storage: 'ephemeral' | 'local' | 'r2' | 'external';
  totalRows: number;
  receiptFiles: number;
  models: Record<string, number>;
}

export interface BackupFile {
  version: 1;
  createdAt: string;
  checksum: string;
  manifest: BackupManifest;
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

export function computeChecksum(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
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
  const tables = payload.tables as Record<string, unknown[]>;
  const known = new Set(BACKUP_MODELS);
  // Incomplete backup detection: every model must be present.
  for (const model of BACKUP_MODELS) {
    if (!Array.isArray(tables[model])) invalidBackup(`required table "${model}" is missing (incomplete backup).`);
  }
  for (const [table, rows] of Object.entries(tables)) {
    if (!known.has(table)) invalidBackup(`unknown table "${table}".`);
    if (!Array.isArray(rows)) invalidBackup(`table "${table}" must be a list of rows.`);
    rows.forEach((row, index) => {
      if (!isPlainObject(row)) invalidBackup(`row ${index + 1} of "${table}" is not an object.`);
    });
  }
  if (payload.receipts !== undefined && !isPlainObject(payload.receipts)) invalidBackup('receipts must be an object.');
  const receipts = (payload.receipts ?? {}) as Record<string, unknown>;
  for (const [name, value] of Object.entries(receipts)) {
    if (!RECEIPT_NAME.test(name)) invalidBackup(`bad receipt name "${name}".`);
    if (typeof value !== 'string' || !BASE64.test(value)) invalidBackup(`bad receipt data for "${name}".`);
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
    const storage = row.storage === 'r2' ? 'r2' : 'db';
    const hasData = row.data !== undefined && row.data !== null;
    if (storage === 'db' && !hasData) invalidBackup(`file asset "${row.fileName}" has no data.`);
    if (hasData) {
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
  for (const row of rowsOf('companyDocument')) {
    if (typeof row.fileName !== 'string' || !row.fileName) invalidBackup('company document row has no file name.');
    if (typeof row.mimeType !== 'string' || !row.mimeType) invalidBackup('company document row has no MIME type.');
    if (!Number.isInteger(row.sizeBytes) || (row.sizeBytes as number) < 0) invalidBackup('company document row has a bad size.');
    const storage = row.storage === 'r2' ? 'r2' : 'db';
    const hasData = row.data !== undefined && row.data !== null;
    if (storage === 'db' && !hasData) invalidBackup(`company document "${row.fileName}" has no data.`);
    if (hasData) {
      const bytes = decodeBytesStrict(row.data);
      if (!bytes) invalidBackup(`company document "${row.fileName}" has bad data.`);
      if (bytes.byteLength !== row.sizeBytes) invalidBackup(`company document "${row.fileName}" size does not match its data.`);
    }
  }
  // Checksum verification if present.
  if (typeof payload.checksum === 'string') {
    const clone = JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;
    clone.checksum = '';
    if (isPlainObject(clone.manifest)) (clone.manifest as Record<string, unknown>).checksum = '';
    const recomputed = computeChecksum(JSON.stringify(clone));
    if (recomputed !== payload.checksum) invalidBackup('checksum mismatch (file may be corrupt).');
  }
  // Manifest consistency if present.
  if (isPlainObject(payload.manifest)) {
    const manifest = payload.manifest as Record<string, unknown>;
    if (typeof manifest.totalRows === 'number') {
      const actual = Object.values(tables).reduce((s, rows) => s + (Array.isArray(rows) ? rows.length : 0), 0);
      if (manifest.totalRows !== actual) invalidBackup('manifest row count does not match tables.');
    }
    if (isPlainObject(manifest.models)) {
      for (const [model, count] of Object.entries(manifest.models)) {
        if (typeof count === 'number' && Array.isArray(tables[model]) && tables[model].length !== count) {
          invalidBackup(`manifest count mismatch for "${model}".`);
        }
      }
    }
  }
}

export function verifyBackupChecksum(raw: string): boolean {
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return false; }
  if (!isPlainObject(payload) || typeof payload.checksum !== 'string') return false;
  const clone = JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;
  clone.checksum = '';
  if (isPlainObject(clone.manifest)) (clone.manifest as Record<string, unknown>).checksum = '';
  return computeChecksum(JSON.stringify(clone)) === (payload as Record<string, unknown>).checksum;
}

async function r2ReadyForBackups(): Promise<boolean> {
  try {
    return await r2Available();
  } catch {
    return false;
  }
}

/** Write a full backup of the database and bill files to R2 and/or storage/backups. */
export async function createBackup(client: unknown = prisma) {
  const dbClient = client as typeof prisma;
  const tables: Record<string, Record<string, unknown>[]> = {};
  const modelCounts: Record<string, number> = {};
  let totalRows = 0;
  for (const model of BACKUP_MODELS) {
    const rows = await (dbClient as unknown as Record<string, { findMany: (args?: unknown) => Promise<Record<string, unknown>[]> }>)[model].findMany();
    if (model === 'companyDocument') await inlineCompanyDocumentBytes(rows);
    if (model === 'fileAsset') await inlineFileAssetBytes(rows);
    const mapped = rows.map((row) => toBackupRow(row));
    tables[model] = mapped;
    modelCounts[model] = mapped.length;
    totalRows += mapped.length;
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
  const ephemeral = isEphemeralStorage();
  const useR2 = await r2ReadyForBackups();
  const storage: 'ephemeral' | 'local' | 'r2' = useR2 ? 'r2' : ephemeral ? 'ephemeral' : 'local';
  const payload: BackupFile = {
    version: 1,
    createdAt,
    checksum: '',
    manifest: {
      version: 1,
      createdAt,
      appVersion: APP_VERSION,
      checksum: '',
      storage,
      totalRows,
      receiptFiles: Object.keys(receipts).length,
      models: modelCounts,
    },
    tables,
    receipts,
  };
  const checksum = computeChecksum(JSON.stringify(payload));
  payload.checksum = checksum;
  payload.manifest.checksum = checksum;
  const json = JSON.stringify(payload);
  const fileName = `backup-${createdAt.replace(/[:.]/g, '-')}.json`;
  if (useR2) {
    await uploadToR2(backupR2Key(fileName), Buffer.from(json, 'utf8'), 'application/json');
  }
  if (!ephemeral || !useR2) {
    const dir = backupDir();
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, fileName), json, 'utf8');
  }
  if (ephemeral && !useR2) {
    console.warn('WARNING: backup written to ephemeral /tmp storage. Configure R2, S3 or Google Drive for persistence.');
  }
  return {
    fileName,
    createdAt,
    sizeBytes: Buffer.byteLength(json),
    rows: totalRows,
    receiptFiles: Object.keys(receipts).length,
    checksum,
    storage,
    manifest: payload.manifest,
  };
}

export interface BackupLocationStatus {
  local: boolean;
  r2: boolean;
  s3: boolean;
  googleDrive: boolean;
}

export interface BackupRecord {
  name: string;
  locations: BackupLocationStatus;
  durable: boolean;
}

async function listLocalBackupNames(): Promise<string[]> {
  try {
    return (await readdir(backupDir())).filter((n) => BACKUP_NAME.test(n));
  } catch {
    return [];
  }
}

async function listRemoteBackupNames(): Promise<{ s3: string[]; googleDrive: string[]; r2: string[] }> {
  const result = { s3: [] as string[], googleDrive: [] as string[], r2: [] as string[] };
  try {
    result.r2 = await listBackupsInR2();
  } catch {
    // Remote listing is optional; never break local listing.
  }
  try {
    const mod = await import('./s3-storage');
    if (typeof mod.listBackupsS3 === 'function') result.s3 = await mod.listBackupsS3();
  } catch {
    // Remote listing is optional; never break local listing.
  }
  try {
    const mod = await import('./google-drive');
    if (typeof mod.listGoogleDriveFiles === 'function') {
      const files = await mod.listGoogleDriveFiles();
      result.googleDrive = files.map((f: { name: string }) => f.name).filter((n: string) => BACKUP_NAME.test(n));
    }
  } catch {
    // Remote listing is optional; never break local listing.
  }
  return result;
}

export async function listBackupRecords(): Promise<BackupRecord[]> {
  const local = new Set(await listLocalBackupNames());
  const remote = await listRemoteBackupNames();
  const s3 = new Set(remote.s3);
  const googleDrive = new Set(remote.googleDrive);
  const r2 = new Set(remote.r2);
  const all = new Set([...local, ...s3, ...googleDrive, ...r2]);
  return [...all]
    .sort()
    .reverse()
    .map((name) => {
      const locations = { local: local.has(name), r2: r2.has(name), s3: s3.has(name), googleDrive: googleDrive.has(name) };
      return { name, locations, durable: locations.r2 || locations.s3 || locations.googleDrive };
    });
}

export async function listBackups() {
  return (await listBackupRecords()).map((record) => record.name);
}

function backupNameDate(name: string): number | null {
  const raw = name.replace(/^backup-/, '').replace(/\.json$/, '');
  const iso = raw.replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, 'T$1:$2:$3.$4Z');
  const time = Date.parse(iso);
  return Number.isNaN(time) ? null : time;
}

export interface BackupStatus {
  generatedAt: string;
  ok: boolean;
  latestBackup: string | null;
  latestBackupAt: string | null;
  latestBackupAgeHours: number | null;
  latestBackupDurable: boolean;
  totalBackups: number;
  durableBackups: number;
  maxAgeHours: number;
  ephemeralHost: boolean;
  storage: {
    r2: boolean;
    s3: boolean;
    googleDriveConfigured: boolean;
    googleDriveConnected: boolean;
  };
  warnings: string[];
}

/** Real backup status from the backup list and configured remote stores. */
export async function getBackupStatus(nowMs = Date.now()): Promise<BackupStatus> {
  const maxAgeHours = Math.max(1, Number(process.env.BACKUP_STATUS_MAX_AGE_HOURS ?? '24') || 24);
  const records = await listBackupRecords();
  let r2 = false;
  try {
    r2 = await r2Available();
  } catch {
    r2 = false;
  }
  let s3 = false;
  try {
    const mod = await import('./s3-storage');
    s3 = typeof mod.s3Configured === 'function' ? mod.s3Configured() : false;
  } catch {
    s3 = false;
  }
  let googleDriveConfigured = false;
  let googleDriveConnected = false;
  try {
    const mod = await import('./google-drive');
    googleDriveConfigured = typeof mod.googleDriveConfigured === 'function' ? mod.googleDriveConfigured() : false;
    if (googleDriveConfigured) {
      const status = await mod.getGoogleDriveStatus();
      googleDriveConnected = Boolean(status.connected);
    }
  } catch {
    googleDriveConnected = false;
  }

  // Records are sorted newest first by name.
  const sorted = [...records].sort((a, b) => (backupNameDate(b.name) ?? 0) - (backupNameDate(a.name) ?? 0));
  const latest = sorted[0] ?? null;
  const latestTime = latest ? backupNameDate(latest.name) : null;
  const latestAt = latestTime !== null ? new Date(latestTime).toISOString() : null;
  const ageHours = latestTime !== null ? Math.round(((nowMs - latestTime) / 3_600_000) * 10) / 10 : null;
  const durableCount = records.filter((r) => r.durable).length;
  const ephemeralHost = isEphemeralStorage();
  const warnings: string[] = [];

  if (!latest) warnings.push('No backup file found. Create a backup before any destructive change.');
  else {
    if (!latest.durable) warnings.push('The latest backup is stored only on this server. Add R2, S3 or Google Drive storage.');
    if (ageHours !== null && ageHours > maxAgeHours) warnings.push(`The latest backup is ${ageHours} hours old (limit ${maxAgeHours} hours).`);
  }
  if (!r2 && !s3 && !googleDriveConnected) {
    warnings.push('No durable off-server backup store is connected.');
  }
  if (ephemeralHost && !r2 && !s3 && !googleDriveConfigured) {
    warnings.push('This server uses temporary storage. Backups on local disk can be lost on restart.');
  }

  const ok = Boolean(latest && latest.durable && ageHours !== null && ageHours <= maxAgeHours && warnings.length === 0);
  return {
    generatedAt: new Date(nowMs).toISOString(),
    ok,
    latestBackup: latest?.name ?? null,
    latestBackupAt: latestAt,
    latestBackupAgeHours: ageHours,
    latestBackupDurable: Boolean(latest?.durable),
    totalBackups: records.length,
    durableBackups: durableCount,
    maxAgeHours,
    ephemeralHost,
    storage: { r2, s3, googleDriveConfigured, googleDriveConnected },
    warnings,
  };
}

export async function readBackupFile(fileName: string) {
  if (!BACKUP_NAME.test(fileName)) throw new ApiError(422, 'Backup file name is not valid.', 'INVALID_BACKUP_NAME');
  const localPath = path.join(backupDir(), fileName);
  try {
    return await readFile(localPath, 'utf8');
  } catch {
    // Fall back to durable storage when the local copy is missing (for example after an ephemeral serverless instance restarts).
  }
  try {
    if (await r2Available()) {
      const bytes = await downloadFromR2(backupR2Key(fileName));
      if (bytes) return bytes.toString('utf8');
    }
  } catch {
    // Try the next provider.
  }
  try {
    const mod = await import('./s3-storage');
    if (typeof mod.downloadBackupFromS3 === 'function') return await mod.downloadBackupFromS3(fileName);
  } catch {
    // Try the next provider.
  }
  try {
    const mod = await import('./google-drive');
    if (typeof mod.downloadBackupFromGoogleDrive === 'function') return await mod.downloadBackupFromGoogleDrive(fileName);
  } catch {
    // Fall through to the original error below.
  }
  throw new ApiError(404, 'Backup file not found.', 'BACKUP_NOT_FOUND');
}

export interface BackupPreview {
  createdAt: string;
  appVersion: string | null;
  checksum: string;
  integrityOk: boolean;
  totalRows: number;
  recordCounts: Record<string, number>;
}

/** Preview a backup without modifying any data. */
export function previewBackup(raw: string): BackupPreview {
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    throw new ApiError(422, 'The backup file is not valid JSON.', 'INVALID_BACKUP');
  }
  validateBackupPayload(payload);
  const integrityOk = verifyBackupChecksum(raw);
  const recordCounts: Record<string, number> = {};
  let totalRows = 0;
  for (const model of BACKUP_MODELS) {
    const n = Array.isArray(payload.tables[model]) ? payload.tables[model].length : 0;
    recordCounts[model] = n;
    totalRows += n;
  }
  const manifest = isPlainObject(payload.manifest) ? (payload.manifest as Record<string, unknown>) : null;
  return {
    createdAt: payload.createdAt,
    appVersion: typeof manifest?.appVersion === 'string' ? manifest.appVersion : null,
    checksum: payload.checksum,
    integrityOk,
    totalRows,
    recordCounts,
  };
}

interface D1StatementLike {
  bind(...values: unknown[]): D1StatementLike;
}

interface D1DatabaseLike {
  prepare(sql: string): D1StatementLike;
  batch(statements: D1StatementLike[]): Promise<unknown>;
}

const D1_MAX_PARAMS_PER_QUERY = 90;

function quoteSqlIdentifier(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function backupTableName(modelKey: string): string {
  return modelKey.charAt(0).toUpperCase() + modelKey.slice(1);
}

function d1BindValue(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (value instanceof Uint8Array) return Uint8Array.from(value).buffer;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'object') return JSON.stringify(value);
  return value;
}

/** D1 only supports atomic writes through its own batch API; Prisma transactions are ignored on D1. */
async function restoreWithD1Batch(
  d1: D1DatabaseLike,
  payload: BackupFile,
  companyDocumentRows: Record<string, unknown>[] | null,
  fileAssetRows: Record<string, unknown>[] | null,
): Promise<number> {
  const statements: D1StatementLike[] = [];
  // The verified restore is the only path allowed to replace ledger rows.
  for (const trigger of LEDGER_TRIGGERS) {
    statements.push(d1.prepare(`DROP TRIGGER IF EXISTS ${quoteSqlIdentifier(trigger)}`));
  }
  for (const modelKey of [...BACKUP_MODELS].reverse()) {
    statements.push(d1.prepare(`DELETE FROM ${quoteSqlIdentifier(backupTableName(modelKey))}`));
  }
  let restored = 0;
  for (const modelKey of BACKUP_MODELS) {
    const rows = modelKey === 'companyDocument' && companyDocumentRows
      ? companyDocumentRows
      : modelKey === 'fileAsset' && fileAssetRows
        ? fileAssetRows
        : (payload.tables[modelKey] ?? []).map((row) => fromBackupRow(row as Record<string, unknown>));
    if (!rows.length) continue;
    const table = backupTableName(modelKey);
    const groups = new Map<string, { columns: string[]; rows: Record<string, unknown>[] }>();
    for (const row of rows) {
      const rowColumns = Object.keys(row).filter((column) => row[column] !== undefined).sort();
      if (!rowColumns.length) continue;
      const groupKey = rowColumns.join('\u0000');
      const group = groups.get(groupKey);
      if (group) group.rows.push(row);
      else groups.set(groupKey, { columns: rowColumns, rows: [row] });
    }
    for (const group of groups.values()) {
      const chunkSize = Math.max(1, Math.floor(D1_MAX_PARAMS_PER_QUERY / group.columns.length));
      for (let offset = 0; offset < group.rows.length; offset += chunkSize) {
        const chunk = group.rows.slice(offset, offset + chunkSize);
        const placeholder = `(${group.columns.map(() => '?').join(', ')})`;
        const sql = `INSERT INTO ${quoteSqlIdentifier(table)} (${group.columns.map(quoteSqlIdentifier).join(', ')}) VALUES ${chunk.map(() => placeholder).join(', ')}`;
        const params = chunk.flatMap((row) => group.columns.map((column) => d1BindValue(row[column])));
        statements.push(d1.prepare(sql).bind(...params));
        restored += chunk.length;
      }
    }
  }
  for (const sql of ledgerTriggerSql()) statements.push(d1.prepare(sql));
  await d1.batch(statements);
  return restored;
}

/** Replace all data with the contents of a backup. Bill files are restored too. */
export async function restoreBackup(raw: string, client: unknown = prisma) {
  const dbClient = client as typeof prisma;
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    throw new ApiError(422, 'The backup file is not valid JSON.', 'INVALID_BACKUP');
  }
  validateBackupPayload(payload);
  let restored = 0;
  const companyDocumentRows = Array.isArray(payload.tables.companyDocument) && payload.tables.companyDocument.length
    ? await prepareCompanyDocumentRestore(payload.tables.companyDocument as Record<string, unknown>[])
    : null;
  const fileAssetRows = Array.isArray(payload.tables.fileAsset) && payload.tables.fileAsset.length
    ? await prepareFileAssetRestore(payload.tables.fileAsset as Record<string, unknown>[])
    : null;
  const d1 = getD1Binding() as D1DatabaseLike | null;
  if (d1 && typeof d1.prepare === 'function' && typeof d1.batch === 'function') {
    restored = await restoreWithD1Batch(d1, payload, companyDocumentRows, fileAssetRows);
  } else {
  const operations: Prisma.PrismaPromise<unknown>[] = [];
    // The verified restore is the only path allowed to replace ledger rows.
    for (const trigger of LEDGER_TRIGGERS) {
      operations.push(dbClient.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${trigger}"`));
    }
    // Use one batch transaction so it works on SQLite, PostgreSQL and Cloudflare D1.
    // Delete in reverse dependency order (children first) so foreign keys are respected.
    for (const model of [...BACKUP_MODELS].reverse()) {
      const table = model.charAt(0).toUpperCase() + model.slice(1);
      operations.push(dbClient.$executeRawUnsafe(`DELETE FROM "${table.replace(/"/g, '""')}"`));
    }
    for (const model of BACKUP_MODELS) {
      const rows = model === 'companyDocument' && companyDocumentRows
        ? companyDocumentRows
        : model === 'fileAsset' && fileAssetRows
          ? fileAssetRows
          : (payload.tables[model] ?? []).map((row) => fromBackupRow(row as Record<string, unknown>));
      if (!rows.length) continue;
      const delegate = (dbClient as unknown as Record<string, { createMany: (args: unknown) => Prisma.PrismaPromise<unknown> }>)[model];
      operations.push(delegate.createMany({ data: rows as never[] }));
      restored += rows.length;
    }
    for (const sql of ledgerTriggerSql()) operations.push(dbClient.$executeRawUnsafe(sql));
  await dbClient.$transaction(operations);
  }
  const dir = receiptDir();
  await mkdir(dir, { recursive: true });
  let files = 0;
  for (const [name, base64] of Object.entries(payload.receipts ?? {})) {
    if (!RECEIPT_NAME.test(name)) continue;
    await writeFile(path.join(dir, name), Buffer.from(base64, 'base64'));
    files += 1;
  }
  return { rows: restored, receiptFiles: files, backupCreatedAt: payload.createdAt ?? null, checksum: payload.checksum };
}

/** Retention: delete oldest backups beyond keepCount. */
export async function pruneBackups(keepCount: number) {
  const names = (await listBackups()).sort(); // oldest first (backup-... sorts ascending by date)
  const toDelete = names.slice(0, Math.max(0, names.length - keepCount));
  for (const name of toDelete) {
    try { await unlink(path.join(backupDir(), name)); } catch { /* ignore */ }
    try {
      if (await r2Available()) await deleteFromR2(backupR2Key(name));
    } catch { /* ignore */ }
  }
  return { deleted: toDelete.length, kept: names.length - toDelete.length };
}
