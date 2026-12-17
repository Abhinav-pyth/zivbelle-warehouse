import { z } from 'zod';
import type { RoleCode } from '@prisma/client';
import { prisma } from './db';
import { ApiError } from './http';
import { auditSafe } from './audit';
import type { SessionUser } from './auth';

export const CONTACT_CATEGORIES = ['COURIER', 'SUPPLIER', 'BANK', 'OFFICE', 'STAFF', 'OTHER'] as const;
export type ContactCategory = (typeof CONTACT_CATEGORIES)[number];

const WRITE_ROLES: RoleCode[] = ['ADMIN', 'WAREHOUSE_MANAGER'];

const phoneSchema = z.string().trim().min(6, 'Enter a phone number.').max(25, 'Phone number is too long.')
  .regex(/^[0-9+\-\s()]+$/, 'Use digits, spaces, +, - or brackets only.');

const contactSchema = z.object({
  name: z.string().trim().min(2, 'Name is too short.').max(120),
  category: z.enum(CONTACT_CATEGORIES).optional(),
  role: z.string().trim().max(100).nullable().optional(),
  company: z.string().trim().max(150).nullable().optional(),
  phone: phoneSchema,
  altPhone: phoneSchema.nullable().optional().or(z.literal('')),
  email: z.string().trim().email('Enter a valid email address.').max(200).nullable().optional().or(z.literal('')),
  notes: z.string().trim().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
});

export type ContactInput = z.infer<typeof contactSchema>;

function assertCanWrite(user: SessionUser) {
  if (!WRITE_ROLES.includes(user.role)) {
    throw new ApiError(403, 'Only an administrator or warehouse manager can change contacts.', 'FORBIDDEN');
  }
}

export async function listContacts(search = '') {
  const term = search.trim();
  return prisma.importantContact.findMany({
    where: term
      ? {
          OR: [
            { name: { contains: term, mode: 'insensitive' } },
            { role: { contains: term, mode: 'insensitive' } },
            { company: { contains: term, mode: 'insensitive' } },
            { phone: { contains: term } },
            { altPhone: { contains: term } },
            { email: { contains: term, mode: 'insensitive' } },
          ],
        }
      : {},
    orderBy: [{ category: 'asc' }, { name: 'asc' }],
  });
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
