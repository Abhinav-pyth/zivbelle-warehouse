import { gunzipSync, gzipSync } from 'zlib';
import { prisma } from './db';
import { r2Available, uploadToR2, downloadFromR2, deleteFromR2, r2KeyFor } from './r2-storage';

export const GZIP_ENCODING = 'gzip';
export const RAW_ENCODING = 'raw';

export interface NewFileAsset {
  fileName: string;
  mimeType: string;
  data: Uint8Array;
}

/** Compress file bytes with gzip for storage in PostgreSQL. */
export function encodeFileData(data: Uint8Array) {
  return {
    data: Uint8Array.from(gzipSync(data)),
    encoding: GZIP_ENCODING,
  };
}

/** Read stored file bytes. Old rows use "raw" and are returned as-is. */
export function decodeFileData(data: Uint8Array, encoding: string) {
  if (encoding === GZIP_ENCODING) return Buffer.from(gunzipSync(data));
  return Buffer.from(data);
}

/** Store a file in R2 when configured, otherwise gzip it in PostgreSQL. */
export async function createFileAsset(input: NewFileAsset) {
  if (await r2Available()) {
    const r2Key = r2KeyFor(input.fileName);
    await uploadToR2(r2Key, input.data, input.mimeType);
    return prisma.fileAsset.create({
      data: {
        fileName: input.fileName,
        mimeType: input.mimeType,
        sizeBytes: input.data.byteLength,
        data: null,
        encoding: RAW_ENCODING,
        storage: 'r2',
        r2Key,
      },
    });
  }
  const stored = encodeFileData(input.data);
  return prisma.fileAsset.create({
    data: {
      fileName: input.fileName,
      mimeType: input.mimeType,
      sizeBytes: input.data.byteLength,
      data: stored.data,
      encoding: stored.encoding,
      storage: 'db',
    },
  });
}

/** Read the bytes of a stored file from R2 or PostgreSQL. */
export async function getFileAssetBytes(asset: {
  data: Uint8Array | null;
  encoding: string;
  storage: string;
  r2Key: string | null;
}): Promise<Buffer> {
  if (asset.storage === 'r2' && asset.r2Key) {
    const bytes = await downloadFromR2(asset.r2Key);
    return bytes ?? Buffer.alloc(0);
  }
  if (!asset.data) return Buffer.alloc(0);
  return decodeFileData(asset.data, asset.encoding);
}

/** Load a FileAsset row together with its bytes. */
export async function readFileAsset(id: string) {
  const asset = await prisma.fileAsset.findUnique({
    where: { id },
    select: { id: true, fileName: true, mimeType: true, sizeBytes: true, data: true, encoding: true, storage: true, r2Key: true },
  });
  if (!asset) return null;
  const bytes = await getFileAssetBytes(asset);
  return { asset, bytes };
}

export interface FileAssetAudit {
  total: number;
  gzip: number;
  raw: number;
  r2: number;
  corrupt: { id: string; fileName: string; reason: string }[];
}

/** Check every stored file row: count encodings and find bad or corrupt data. */
export async function auditFileAssets(): Promise<FileAssetAudit> {
  const rows = await prisma.fileAsset.findMany({
    select: { id: true, fileName: true, data: true, encoding: true, sizeBytes: true, storage: true },
  });
  const result: FileAssetAudit = { total: rows.length, gzip: 0, raw: 0, r2: 0, corrupt: [] };
  for (const row of rows) {
    if ((row as { storage?: string }).storage === 'r2') {
      result.r2 += 1;
      continue;
    }
    if (row.encoding === GZIP_ENCODING) result.gzip += 1;
    else if (row.encoding === RAW_ENCODING) result.raw += 1;
    else {
      result.corrupt.push({ id: row.id, fileName: row.fileName, reason: `Unknown encoding "${row.encoding}".` });
      continue;
    }
    try {
      const bytes = decodeFileData(row.data as Uint8Array, row.encoding);
      if (bytes.byteLength !== row.sizeBytes) {
        result.corrupt.push({ id: row.id, fileName: row.fileName, reason: `Size is ${bytes.byteLength} bytes, expected ${row.sizeBytes}.` });
      }
    } catch {
      result.corrupt.push({ id: row.id, fileName: row.fileName, reason: 'Data cannot be decoded.' });
    }
  }
  return result;
}

/** Delete a FileAsset record and its R2 object when present. */
export async function deleteFileAsset(id: string) {
  try {
    const row = await prisma.fileAsset.findUnique({ where: { id }, select: { storage: true, r2Key: true } });
    if (row?.storage === 'r2' && row.r2Key) await deleteFromR2(row.r2Key);
    await prisma.fileAsset.delete({ where: { id } });
  } catch {
    // Already gone.
  }
}
