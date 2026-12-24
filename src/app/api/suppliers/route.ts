import { NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson, parseSearchParams } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';
import { CACHE_TAGS, dropCache } from '@/lib/server-cache';

const supplierSchema = z.object({
  name: z.string().trim().min(2).max(150),
  contactPerson: z.string().trim().max(100).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  email: z.string().trim().email().max(200).nullable().optional().or(z.literal('')),
  gstin: z.string().trim().max(20).nullable().optional(),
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
    const where: Prisma.SupplierWhereInput = {
      deletedAt: null,
      ...(search
        ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { contactPerson: { contains: search, mode: 'insensitive' } }, { phone: { contains: search } }, { gstin: { contains: search, mode: 'insensitive' } }] }
        : {}),
    };
    const suppliers = await prisma.supplier.findMany({
      where, orderBy: { name: 'asc' }, include: { _count: { select: { purchases: true } } },
    });
    return NextResponse.json(serialize({ items: suppliers }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'suppliers.write' });
    const body = supplierSchema.parse(await readJson(request));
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
