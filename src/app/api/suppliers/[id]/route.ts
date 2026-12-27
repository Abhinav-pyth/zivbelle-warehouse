import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';
import { CACHE_TAGS, dropCache } from '@/lib/server-cache';
import { gstinField, phoneField } from '@/lib/validation';

const updateSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  contactPerson: z.string().trim().max(100).nullable().optional(),
  phone: phoneField,
  email: z.string().trim().email().max(200).nullable().optional().or(z.literal('')),
  gstin: gstinField,
  address: z.string().trim().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
  leadTimeDays: z.number().int().min(0).max(365).optional(),
  safetyStockDays: z.number().int().min(0).max(365).optional(),
});

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiUser(request, { permission: 'suppliers.read' });
    const { id } = await params;
    const supplier = await prisma.supplier.findFirst({ where: { id, deletedAt: null } });
    if (!supplier) throw new ApiError(404, 'Supplier not found.', 'SUPPLIER_NOT_FOUND');
    return NextResponse.json(serialize({ supplier }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'suppliers.write' });
    const { id } = await params;
    const body = updateSchema.parse(await readJson(request));
    const existing = await prisma.supplier.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new ApiError(404, 'Supplier not found.', 'SUPPLIER_NOT_FOUND');
    if (body.name && body.name.toLowerCase() !== existing.name.toLowerCase()) {
      const dup = await prisma.supplier.findFirst({ where: { name: { equals: body.name, mode: 'insensitive' }, deletedAt: null, id: { not: id } } });
      if (dup) throw new ApiError(409, 'A supplier with this name already exists.', 'DUPLICATE_SUPPLIER');
    }
    const supplier = await prisma.supplier.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.contactPerson !== undefined ? { contactPerson: body.contactPerson || null } : {}),
        ...(body.phone !== undefined ? { phone: body.phone || null } : {}),
        ...(body.email !== undefined ? { email: body.email || null } : {}),
        ...(body.gstin !== undefined ? { gstin: body.gstin?.toUpperCase() || null } : {}),
        ...(body.address !== undefined ? { address: body.address || null } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        ...(body.leadTimeDays !== undefined ? { leadTimeDays: body.leadTimeDays } : {}),
        ...(body.safetyStockDays !== undefined ? { safetyStockDays: body.safetyStockDays } : {}),
      },
    });
    dropCache(CACHE_TAGS.suppliers);
    await auditSafe({ userId: user.id, action: 'SUPPLIER_UPDATED', entityType: 'SUPPLIER', entityId: id, details: { name: supplier.name } });
    return NextResponse.json(serialize({ supplier }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'suppliers.write' });
    const { id } = await params;
    const existing = await prisma.supplier.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new ApiError(404, 'Supplier not found.', 'SUPPLIER_NOT_FOUND');
    await prisma.supplier.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
    dropCache(CACHE_TAGS.suppliers);
    await auditSafe({ userId: user.id, action: 'SUPPLIER_ARCHIVED', entityType: 'SUPPLIER', entityId: id, details: { name: existing.name } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
