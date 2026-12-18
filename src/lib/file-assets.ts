import { gunzipSync, gzipSync } from 'zlib';
import { prisma } from './db';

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

/** Compress file bytes and create the FileAsset record in the database. */
export async function createFileAsset(input: NewFileAsset) {
  const stored = encodeFileData(input.data);
  return prisma.fileAsset.create({
    data: {
      fileName: input.fileName,
      mimeType: input.mimeType,
      sizeBytes: input.data.byteLength,
      data: stored.data,
      encoding: stored.encoding,
    },
  });
}

export interface FileAssetAudit {
  total: number;
  gzip: number;
  raw: number;
  corrupt: { id: string; fileName: string; reason: string }[];
}

/** Check every stored file row: count encodings and find bad or corrupt data. */
export async function auditFileAssets(): Promise<FileAssetAudit> {
  const rows = await prisma.fileAsset.findMany({
    select: { id: true, fileName: true, data: true, encoding: true, sizeBytes: true },
  });
  const result: FileAssetAudit = { total: rows.length, gzip: 0, raw: 0, corrupt: [] };
  for (const row of rows) {
    if (row.encoding === GZIP_ENCODING) result.gzip += 1;
    else if (row.encoding === RAW_ENCODING) result.raw += 1;
    else {
      result.corrupt.push({ id: row.id, fileName: row.fileName, reason: `Unknown encoding "${row.encoding}".` });
      continue;
    }
    try {
      const bytes = decodeFileData(row.data, row.encoding);
      if (bytes.byteLength !== row.sizeBytes) {
        result.corrupt.push({ id: row.id, fileName: row.fileName, reason: `Size is ${bytes.byteLength} bytes, expected ${row.sizeBytes}.` });
      }
    } catch {
      result.corrupt.push({ id: row.id, fileName: row.fileName, reason: 'Data cannot be decoded.' });
    }
  }
  return result;
}

/** Delete a FileAsset record. Ignores missing records. */
export async function deleteFileAsset(id: string) {
  try {
    await prisma.fileAsset.delete({ where: { id } });
  } catch {
    // Already gone.
  }
}
