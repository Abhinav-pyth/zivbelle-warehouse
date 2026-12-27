import { NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson, parseSearchParams } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';
import { CACHE_TAGS, dropCache } from '@/lib/server-cache';
import { gstinField, phoneField } from '@/lib/validation';

const supplierSchema = z.object({
  name: z.string().trim().min(2).max(150),
  contactPerson: z.string().trim().max(100).nullable().optional(),
  phone: phoneField,
  email: z.string().trim().email().max(200).nullable().optional().or(z.literal('')),
  gstin: gstinField,
  address: z.string().trim().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
  leadTimeDays: z.number().int().min(0).max(365).optional(),
  safetyStockDays: z.number().int().min(0).max(365).optional(),
});

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'suppliers.read' });
    const q = parseSearchParams(request.url);
    const search = q.get('search').trim();
    const page = Math.max(1, Number(q.get('page')) || 1);
    const requestedSize = Number(q.get('pageSize')) || 25;
    const pageSize = [25, 50, 100].includes(requestedSize) ? requestedSize : Math.min(100, Math.max(1, requestedSize));
    const where: Prisma.SupplierWhereInput = {
      deletedAt: null,
      ...(search
        ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { contactPerson: { contains: search, mode: 'insensitive' } }, { phone: { contains: search } }, { gstin: { contains: search, mode: 'insensitive' } }] }
        : {}),
    };
    const [total, suppliers] = await Promise.all([
      prisma.supplier.count({ where }),
      prisma.supplier.findMany({ where, orderBy: { name: 'asc' }, include: { _count: { select: { purchases: true } } }, skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    const totalPages = pageSize > 0 ? Math.ceil(total / pageSize) : 0;
    return NextResponse.json(serialize({ items: suppliers, total, page, pageSize, totalPages }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'suppliers.write' });
    const body = supplierSchema.parse(await readJson(request));
    const dup = await prisma.supplier.findFirst({ where: { name: { equals: body.name, mode: 'insensitive' }, deletedAt: null } });
    if (dup) throw new ApiError(409, 'A supplier with this name already exists.', 'DUPLICATE_SUPPLIER');
    const supplier = await prisma.supplier.create({
      data: {
        name: body.name, contactPerson: body.contactPerson || null, phone: body.phone || null,
        email: body.email || null, gstin: body.gstin?.toUpperCase() || null, address: body.address || null,
        isActive: body.isActive ?? true,
        leadTimeDays: body.leadTimeDays ?? 7,
        safetyStockDays: body.safetyStockDays ?? 7,
      },
    });
    dropCache(CACHE_TAGS.suppliers);
    await auditSafe({ userId: user.id, action: 'SUPPLIER_CREATED', entityType: 'SUPPLIER', entityId: supplier.id, details: { name: supplier.name } });
    return NextResponse.json(serialize({ supplier }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
