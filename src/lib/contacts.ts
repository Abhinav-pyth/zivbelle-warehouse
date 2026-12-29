import { z } from 'zod';
import type { ImportantContact } from '@prisma/client';
type RoleCode = string;
import { prisma } from './db';
import { ApiError } from './http';
import { auditSafe } from './audit';
import type { SessionUser } from './auth';
import { EMAIL_ERROR, isValidEmail, isValidPhone, normalizeIndianPhone, PHONE_ERROR } from './validation';

export const CONTACT_CATEGORIES = ['COURIER', 'SUPPLIER', 'BANK', 'OFFICE', 'STAFF', 'OTHER'] as const;
export type ContactCategory = (typeof CONTACT_CATEGORIES)[number];

const WRITE_ROLES: RoleCode[] = ['ADMIN', 'WAREHOUSE_MANAGER'];

const phoneSchema = z.string().trim().min(1, 'Phone number is required.').max(25, 'Phone number is too long.')
  .refine(isValidPhone, PHONE_ERROR)
  .transform((v) => normalizeIndianPhone(v));

const optionalPhoneSchema = z.string().trim().max(25, 'Phone number is too long.')
  .refine((v) => v === '' || isValidPhone(v), { message: PHONE_ERROR })
  .transform((v) => (v === '' ? '' : normalizeIndianPhone(v)))
  .nullable()
  .optional();

const optionalEmailSchema = z.string().trim().max(200, 'Email address is too long.')
  .refine((v) => v === '' || isValidEmail(v), { message: EMAIL_ERROR })
  .nullable()
  .optional();

const contactSchema = z.object({
  name: z.string().trim().min(2, 'Name is too short.').max(120),
  category: z.enum(CONTACT_CATEGORIES).optional(),
  role: z.string().trim().max(100).nullable().optional(),
  company: z.string().trim().max(150).nullable().optional(),
  phone: phoneSchema,
  altPhone: optionalPhoneSchema,
  email: optionalEmailSchema,
  notes: z.string().trim().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
});

export type ContactInput = z.infer<typeof contactSchema>;

function assertCanWrite(user: SessionUser) {
  if (!WRITE_ROLES.includes(user.role)) {
    throw new ApiError(403, 'Only an administrator or warehouse manager can change contacts.', 'FORBIDDEN');
  }
}

export interface ContactListOptions {
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface ContactListResult {
  items: ImportantContact[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export async function listContacts(
  searchOrOptions: string | ContactListOptions = '',
  pageArg = 1,
  pageSizeArg = 25,
): Promise<ContactListResult> {
  let search = '';
  let page = pageArg;
  let pageSize = pageSizeArg;
  if (typeof searchOrOptions === 'object' && searchOrOptions !== null) {
    search = searchOrOptions.search ?? '';
    page = searchOrOptions.page ?? page;
    pageSize = searchOrOptions.pageSize ?? pageSize;
  } else {
    search = searchOrOptions;
  }
  search = String(search ?? '').trim();
  page = Math.max(1, Number(page) || 1);
  const requestedSize = Number(pageSize) || 25;
  pageSize = [25, 50, 100].includes(requestedSize) ? requestedSize : Math.min(100, Math.max(1, requestedSize));

  const where = search
    ? {
        OR: [
          { name: { contains: search } },
          { role: { contains: search } },
          { company: { contains: search } },
          { phone: { contains: search } },
          { altPhone: { contains: search } },
          { email: { contains: search } },
        ],
      }
    : {};

  const [items, total] = await Promise.all([
    prisma.importantContact.findMany({
      where,
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.importantContact.count({ where }),
  ]);

  const totalPages = pageSize > 0 ? Math.ceil(total / pageSize) : 0;
  return { items, total, page, pageSize, totalPages };
}

export async function createContact(input: unknown, user: SessionUser) {
  assertCanWrite(user);
  const body = contactSchema.parse(input);
  const contact = await prisma.importantContact.create({
    data: {
      name: body.name,
      category: body.category ?? 'OTHER',
      role: body.role || null,
      company: body.company || null,
      phone: body.phone,
      altPhone: body.altPhone || null,
      email: body.email || null,
      notes: body.notes || null,
      isActive: body.isActive ?? true,
    },
  });
  await auditSafe({ userId: user.id, action: 'CONTACT_CREATED', entityType: 'CONTACT', entityId: contact.id, details: { name: contact.name } });
  return contact;
}

export async function updateContact(id: string, input: unknown, user: SessionUser) {
  assertCanWrite(user);
  const body = contactSchema.partial().parse(input);
  const existing = await prisma.importantContact.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, 'Contact not found.', 'CONTACT_NOT_FOUND');
  const contact = await prisma.importantContact.update({
    where: { id },
    data: {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.category !== undefined ? { category: body.category } : {}),
      ...(body.role !== undefined ? { role: body.role || null } : {}),
      ...(body.company !== undefined ? { company: body.company || null } : {}),
      ...(body.phone !== undefined ? { phone: body.phone } : {}),
      ...(body.altPhone !== undefined ? { altPhone: body.altPhone || null } : {}),
      ...(body.email !== undefined ? { email: body.email || null } : {}),
      ...(body.notes !== undefined ? { notes: body.notes || null } : {}),
      ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
    },
  });
  await auditSafe({ userId: user.id, action: 'CONTACT_UPDATED', entityType: 'CONTACT', entityId: id, details: { name: contact.name } });
  return contact;
}

export async function deleteContact(id: string, user: SessionUser) {
  assertCanWrite(user);
  const existing = await prisma.importantContact.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, 'Contact not found.', 'CONTACT_NOT_FOUND');
  await prisma.importantContact.delete({ where: { id } });
  await auditSafe({ userId: user.id, action: 'CONTACT_DELETED', entityType: 'CONTACT', entityId: id, details: { name: existing.name } });
  return { ok: true };
}
