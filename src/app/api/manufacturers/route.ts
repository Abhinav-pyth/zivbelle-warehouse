import { NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson, parseSearchParams } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';
import { CACHE_TAGS, dropCache } from '@/lib/server-cache';

const manufacturerSchema = z.object({
  name: z.string().trim().min(2).max(150),
  contactPerson: z.string().trim().max(100).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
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

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'products.read' });
    const q = parseSearchParams(request.url);
    const search = q.get('search').trim();
    const where: Prisma.ManufacturerWhereInput = {
      deletedAt: null,
      ...(search
        ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { contactPerson: { contains: search, mode: 'insensitive' } }, { phone: { contains: search } }] }
        : {}),
    };
    const manufacturers = await prisma.manufacturer.findMany({
      where, orderBy: { name: 'asc' }, include: { _count: { select: { products: { where: { deletedAt: null } } } } },
    });
    const totals = manufacturers.length
      ? await prisma.expense.groupBy({
          by: ['manufacturerId'],
          where: { manufacturerId: { in: manufacturers.map((m) => m.id) } },
          _sum: { amount: true },
        })
      : [];
    const totalMap = new Map(totals.map((t) => [t.manufacturerId, Number(t._sum.amount ?? 0)]));
    const items = manufacturers.map((m) => ({ ...m, totalPaid: totalMap.get(m.id) ?? 0 }));
    return NextResponse.json(serialize({ items }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'products.write' });
    const body = manufacturerSchema.parse(await readJson(request));
    const dup = await prisma.manufacturer.findUnique({ where: { name: body.name } });
    if (dup) {
      if (dup.deletedAt) {
        const restored = await prisma.manufacturer.update({
          where: { id: dup.id },
          data: { deletedAt: null, isActive: body.isActive ?? true, contactPerson: body.contactPerson || null, phone: body.phone || null, email: body.email || null, address: body.address || null, notes: body.notes || null, bankAccountHolder: body.bankAccountHolder || null, bankName: body.bankName || null, bankAccountNumber: body.bankAccountNumber || null, bankIfsc: body.bankIfsc || null, bankBranch: body.bankBranch || null, upiId: body.upiId || null },
        });
        dropCache(CACHE_TAGS.manufacturers);
        return NextResponse.json(serialize({ manufacturer: restored }), { status: 201 });
      }
      return NextResponse.json({ error: { code: 'DUPLICATE_MANUFACTURER', message: 'A manufacturer with this name already exists.' } }, { status: 409 });
    }
    const manufacturer = await prisma.manufacturer.create({
      data: {
        name: body.name, contactPerson: body.contactPerson || null, phone: body.phone || null,
        email: body.email || null, address: body.address || null, notes: body.notes || null,
        bankAccountHolder: body.bankAccountHolder || null, bankName: body.bankName || null,
        bankAccountNumber: body.bankAccountNumber || null, bankIfsc: body.bankIfsc || null,
        bankBranch: body.bankBranch || null, upiId: body.upiId || null,
        isActive: body.isActive ?? true,
      },
    });
    dropCache(CACHE_TAGS.manufacturers);
    await auditSafe({ userId: user.id, action: 'MANUFACTURER_CREATED', entityType: 'MANUFACTURER', entityId: manufacturer.id, details: { name: manufacturer.name } });
    return NextResponse.json(serialize({ manufacturer }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
