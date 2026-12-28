import path from 'path';
import type { Prisma } from '@prisma/client';
type RoleCode = string;
import { prisma } from './db';
import { ApiError } from './http';
import { auditSafe } from './audit';
import type { SessionUser } from './auth';
import { getAppConfig } from './app-config-server';
import { deleteFromR2, downloadFromR2, r2Available, r2KeyFor, uploadToR2 } from './r2-storage';

export const DOCUMENT_CATEGORIES = ['LEGAL', 'TAX', 'GST', 'BANK', 'HR', 'LICENSE', 'CONTRACT', 'OTHER'] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

const WRITE_ROLES: RoleCode[] = ['ADMIN', 'WAREHOUSE_MANAGER'];

const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  txt: 'text/plain',
};

export const DOCUMENT_ACCEPT = Object.keys(MIME_BY_EXT).map((ext) => `.${ext}`).join(',');

export function documentMime(fileName: string): string | null {
  const ext = path.extname(fileName).slice(1).toLowerCase();
  return MIME_BY_EXT[ext] ?? null;
}

function assertCanWrite(user: SessionUser) {
  if (!WRITE_ROLES.includes(user.role)) {
    throw new ApiError(403, 'Only an administrator or warehouse manager can change company documents.', 'FORBIDDEN');
  }
}

function normalizeCategory(value: unknown): DocumentCategory {
  return typeof value === 'string' && (DOCUMENT_CATEGORIES as readonly string[]).includes(value.toUpperCase())
    ? (value.toUpperCase() as DocumentCategory)
    : 'OTHER';
}

function cleanTitle(value: unknown, fallback: string): string {
  const title = (typeof value === 'string' ? value.trim() : '').slice(0, 150) || fallback.slice(0, 150);
  if (title.length < 2) throw new ApiError(422, 'Enter a document title of at least 2 characters.', 'INVALID_TITLE');
  return title;
}

function cleanDescription(value: unknown): string | null {
  const text = typeof value === 'string' ? value.trim().slice(0, 1000) : '';
  return text || null;
}

const META_SELECT = {
  id: true,
  title: true,
  category: true,
  description: true,
  fileName: true,
  mimeType: true,
  sizeBytes: true,
  createdAt: true,
  updatedAt: true,
  uploadedBy: { select: { name: true } },
} as const;

export interface CompanyDocumentListOptions {
  category?: DocumentCategory;
  search?: string;
  page?: number;
  pageSize?: number;
}

export type CompanyDocumentListItem = Prisma.CompanyDocumentGetPayload<{ select: typeof META_SELECT }>;

export interface CompanyDocumentListResult {
  items: CompanyDocumentListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export async function listCompanyDocuments(
  categoryOrOptions?: DocumentCategory | CompanyDocumentListOptions | string,
  pageArg = 1,
  pageSizeArg = 25,
): Promise<CompanyDocumentListResult> {
  let category: DocumentCategory | undefined;
  let search = '';
  let page = pageArg;
  let pageSize = pageSizeArg;
  if (typeof categoryOrOptions === 'object' && categoryOrOptions !== null) {
    category = categoryOrOptions.category;
    search = categoryOrOptions.search ?? '';
    page = categoryOrOptions.page ?? page;
    pageSize = categoryOrOptions.pageSize ?? pageSize;
  } else if (typeof categoryOrOptions === 'string') {
    // Backward compatibility: a string is treated as a category when it is a known category,
    // otherwise as a search term.
    if ((DOCUMENT_CATEGORIES as readonly string[]).includes(categoryOrOptions.toUpperCase())) {
      category = categoryOrOptions.toUpperCase() as DocumentCategory;
    } else {
      search = categoryOrOptions;
    }
  }

  search = String(search ?? '').trim();
  page = Math.max(1, Number(page) || 1);
  const requestedSize = Number(pageSize) || 25;
  pageSize = [25, 50, 100].includes(requestedSize) ? requestedSize : Math.min(100, Math.max(1, requestedSize));

  const where: Record<string, unknown> = {};
  if (category) where.category = category;
  if (search) {
    where.OR = [
      { title: { contains: search } },
      { fileName: { contains: search } },
      { description: { contains: search } },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.companyDocument.findMany({
      where: Object.keys(where).length ? (where as never) : undefined,
      orderBy: { createdAt: 'desc' },
      select: META_SELECT,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.companyDocument.count({ where: Object.keys(where).length ? (where as never) : undefined }),
  ]);

  const totalPages = pageSize > 0 ? Math.ceil(total / pageSize) : 0;
  return { items, total, page, pageSize, totalPages };
}

export async function uploadCompanyDocument(input: {
  bytes: Buffer;
  fileName: string;
  title?: string;
  category?: string;
  description?: string;
}, user: SessionUser) {
  assertCanWrite(user);
  if (!input.bytes.length) throw new ApiError(422, 'The chosen file is empty.', 'VALIDATION_ERROR');
  const fileName = path.basename(input.fileName || 'document').slice(0, 200);
  const mimeType = documentMime(fileName);
  if (!mimeType) {
    throw new ApiError(422, 'Upload a PDF, image, Word, Excel, CSV or text file.', 'INVALID_FILE_TYPE');
  }
  const config = await getAppConfig();
  const maxBytes = config.options.documentsMaxMb * 1024 * 1024;
  if (input.bytes.length > maxBytes) {
    throw new ApiError(422, `File must be ${config.options.documentsMaxMb} MB or smaller. Change this limit in Settings → App configuration.`, 'FILE_TOO_LARGE');
  }
  const fallbackTitle = fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
  const title = cleanTitle(input.title, fallbackTitle || 'Document');
  const category = normalizeCategory(input.category);
  const description = cleanDescription(input.description);
  let doc: CompanyDocumentListItem;
  if (await r2Available()) {
    const r2Key = r2KeyFor(fileName, 'documents');
    await uploadToR2(r2Key, input.bytes, mimeType);
    try {
      doc = await prisma.companyDocument.create({
        data: {
          title,
          category,
          description,
          fileName,
          mimeType,
          sizeBytes: input.bytes.length,
          data: null,
          storage: 'r2',
          r2Key,
          uploadedById: user.id,
        },
        select: META_SELECT,
      });
    } catch (error) {
      await deleteFromR2(r2Key).catch(() => undefined);
      throw error;
    }
  } else {
    doc = await prisma.companyDocument.create({
      data: {
        title,
        category,
        description,
        fileName,
        mimeType,
        sizeBytes: input.bytes.length,
        data: new Uint8Array(input.bytes),
        storage: 'db',
        uploadedById: user.id,
      },
      select: META_SELECT,
    });
  }
  await auditSafe({
    userId: user.id, action: 'COMPANY_DOCUMENT_UPLOADED', entityType: 'COMPANY_DOCUMENT', entityId: doc.id,
    details: { title: doc.title, fileName: doc.fileName, sizeBytes: doc.sizeBytes, category: doc.category },
  });
  return doc;
}

export async function updateCompanyDocument(id: string, input: { title?: string; category?: string; description?: string }, user: SessionUser) {
  assertCanWrite(user);
  const existing = await prisma.companyDocument.findUnique({ where: { id }, select: { id: true, title: true, fileName: true } });
  if (!existing) throw new ApiError(404, 'Document not found.', 'DOCUMENT_NOT_FOUND');
  const doc = await prisma.companyDocument.update({
    where: { id },
    data: {
      ...(input.title !== undefined ? { title: cleanTitle(input.title, existing.title) } : {}),
      ...(input.category !== undefined ? { category: normalizeCategory(input.category) } : {}),
      ...(input.description !== undefined ? { description: cleanDescription(input.description) } : {}),
    },
    select: META_SELECT,
  });
  await auditSafe({ userId: user.id, action: 'COMPANY_DOCUMENT_UPDATED', entityType: 'COMPANY_DOCUMENT', entityId: id, details: { title: doc.title, category: doc.category } });
  return doc;
}

export async function deleteCompanyDocument(id: string, user: SessionUser) {
  assertCanWrite(user);
  const existing = await prisma.companyDocument.findUnique({ where: { id }, select: { id: true, title: true, fileName: true, storage: true, r2Key: true } });
  if (!existing) throw new ApiError(404, 'Document not found.', 'DOCUMENT_NOT_FOUND');
  await prisma.companyDocument.delete({ where: { id } });
  if (existing.storage === 'r2' && existing.r2Key) {
    await deleteFromR2(existing.r2Key).catch(() => undefined);
  }
  await auditSafe({ userId: user.id, action: 'COMPANY_DOCUMENT_DELETED', entityType: 'COMPANY_DOCUMENT', entityId: id, details: { title: existing.title, fileName: existing.fileName } });
  return { ok: true };
}

export async function getCompanyDocumentFile(id: string) {
  const doc = await prisma.companyDocument.findUnique({
    where: { id },
    select: { fileName: true, mimeType: true, sizeBytes: true, data: true, storage: true, r2Key: true },
  });
  if (!doc) throw new ApiError(404, 'Document not found.', 'DOCUMENT_NOT_FOUND');
  let data: Buffer;
  if (doc.storage === 'r2' && doc.r2Key) {
    const stored = await downloadFromR2(doc.r2Key);
    if (!stored) throw new ApiError(404, 'The document file is not available in storage.', 'DOCUMENT_FILE_NOT_FOUND');
    data = stored;
  } else {
    data = Buffer.from(doc.data ?? new Uint8Array());
  }
  return { fileName: doc.fileName, mimeType: doc.mimeType, sizeBytes: doc.sizeBytes, data };
}

export interface CompanyDocumentMigrationResult {
  total: number;
  moved: number;
  failed: { id: string; fileName: string; error: string }[];
}

/** Move legacy database-stored company document bytes to R2. Metadata rows stay in the database. */
export async function migrateCompanyDocumentsToR2(options: { apply?: boolean } = {}): Promise<CompanyDocumentMigrationResult> {
  if (!(await r2Available())) {
    throw new ApiError(503, 'R2 storage is not configured.', 'R2_NOT_CONFIGURED');
  }
  const rows = await prisma.companyDocument.findMany({
    where: { storage: 'db' },
    select: { id: true, fileName: true, mimeType: true, sizeBytes: true, data: true },
  });
  const result: CompanyDocumentMigrationResult = { total: rows.length, moved: 0, failed: [] };
  if (!options.apply) return result;
  for (const row of rows) {
    try {
      const bytes = row.data ? Buffer.from(row.data) : Buffer.alloc(0);
      if (bytes.byteLength !== row.sizeBytes) {
        throw new Error(`Stored size ${bytes.byteLength} does not match ${row.sizeBytes}.`);
      }
      const r2Key = r2KeyFor(row.fileName, 'documents');
      await uploadToR2(r2Key, new Uint8Array(bytes), row.mimeType);
      await prisma.companyDocument.update({
        where: { id: row.id },
        data: { storage: 'r2', r2Key, data: null },
      });
      result.moved += 1;
    } catch (error) {
      result.failed.push({ id: row.id, fileName: row.fileName, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return result;
}
