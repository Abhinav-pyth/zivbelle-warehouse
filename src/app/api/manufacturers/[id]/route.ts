import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';
import { CACHE_TAGS, dropCache } from '@/lib/server-cache';
import { phoneField } from '@/lib/validation';

const updateSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  contactPerson: z.string().trim().max(100).nullable().optional(),
  phone: phoneField,
  email: z.string().trim().email().max(200).nullable().optional().or(z.literal('')),
  address: z.string().trim().max(500).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  bankAccountHolder: z.string().trim().max(150).nullable().optional(),
  bankName: z.string().trim().max(100).nullable().optional(),
  bankAccountNumber: z.string().trim().max(40).nullable().optional(),
  bankIfsc: z.string().trim().max(20).nullable().optional(),
  bankBranch: z.string().trim().max(100).nullable().optional(),
  upiId: z.string().trim().max(100).nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiUser(request, { permission: 'products.read' });
    const { id } = await params;
    const manufacturer = await prisma.manufacturer.findFirst({ where: { id, deletedAt: null }, include: { products: { where: { deletedAt: null }, select: { id: true, name: true, productCode: true } } } });
    if (!manufacturer) throw new ApiError(404, 'Manufacturer not found.', 'MANUFACTURER_NOT_FOUND');
    return NextResponse.json(serialize({ manufacturer }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'products.write' });
    const { id } = await params;
    const body = updateSchema.parse(await readJson(request));
    const existing = await prisma.manufacturer.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new ApiError(404, 'Manufacturer not found.', 'MANUFACTURER_NOT_FOUND');
    if (body.name && body.name !== existing.name) {
      const dup = await prisma.manufacturer.findUnique({ where: { name: body.name } });
      if (dup) throw new ApiError(409, 'A manufacturer with this name already exists.', 'DUPLICATE_MANUFACTURER');
    }
    const manufacturer = await prisma.manufacturer.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.contactPerson !== undefined ? { contactPerson: body.contactPerson || null } : {}),
        ...(body.phone !== undefined ? { phone: body.phone || null } : {}),
        ...(body.email !== undefined ? { email: body.email || null } : {}),
        ...(body.address !== undefined ? { address: body.address || null } : {}),
        ...(body.notes !== undefined ? { notes: body.notes || null } : {}),
        ...(body.bankAccountHolder !== undefined ? { bankAccountHolder: body.bankAccountHolder || null } : {}),
        ...(body.bankName !== undefined ? { bankName: body.bankName || null } : {}),
        ...(body.bankAccountNumber !== undefined ? { bankAccountNumber: body.bankAccountNumber || null } : {}),
        ...(body.bankIfsc !== undefined ? { bankIfsc: body.bankIfsc || null } : {}),
        ...(body.bankBranch !== undefined ? { bankBranch: body.bankBranch || null } : {}),
        ...(body.upiId !== undefined ? { upiId: body.upiId || null } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
      },
    });
    dropCache(CACHE_TAGS.manufacturers);
    await auditSafe({ userId: user.id, action: 'MANUFACTURER_UPDATED', entityType: 'MANUFACTURER', entityId: id, details: { name: manufacturer.name } });
    return NextResponse.json(serialize({ manufacturer }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'products.write' });
    const { id } = await params;
    const existing = await prisma.manufacturer.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new ApiError(404, 'Manufacturer not found.', 'MANUFACTURER_NOT_FOUND');
    await prisma.$transaction([
      prisma.product.updateMany({ where: { manufacturerId: id }, data: { manufacturerId: null } }),
      prisma.manufacturer.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } }),
    ]);
    dropCache(CACHE_TAGS.manufacturers);
    await auditSafe({ userId: user.id, action: 'MANUFACTURER_ARCHIVED', entityType: 'MANUFACTURER', entityId: id, details: { name: existing.name } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
