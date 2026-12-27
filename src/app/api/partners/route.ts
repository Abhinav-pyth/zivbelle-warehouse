import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { jsonError, readJson, parseSearchParams } from '@/lib/http';
import { requireApiUser } from '@/lib/auth';
import { auditSafe } from '@/lib/audit';
import { phoneField } from '@/lib/validation';

const createSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: phoneField,
  email: z.string().trim().email().max(200).optional().nullable().or(z.literal('')),
  notes: z.string().trim().max(500).optional().nullable(),
  isActive: z.boolean().optional(),
});

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'reports.financial' });
    const { searchParams } = parseSearchParams(request.url);
    const q = searchParams.get('q')?.trim() || undefined;
    const page = Math.max(1, Number(searchParams.get('page')) || 1);
    const requestedSize = Number(searchParams.get('pageSize')) || 25;
    const pageSize = [25, 50, 100].includes(requestedSize) ? requestedSize : Math.min(100, Math.max(1, requestedSize));
    const where = q ? { name: { contains: q, mode: 'insensitive' as const } } : undefined;
    const [total, items] = await Promise.all([
      prisma.partner.count({ where }),
      prisma.partner.findMany({ where, orderBy: { name: 'asc' }, skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    const totalPages = pageSize > 0 ? Math.ceil(total / pageSize) : 0;
    return NextResponse.json({ items, total, page, pageSize, totalPages });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const body = createSchema.parse(await readJson(request));
    const item = await prisma.partner.create({
      data: {
        name: body.name,
        phone: body.phone ?? null,
        email: body.email === '' ? null : (body.email ?? null),
        notes: body.notes ?? null,
        isActive: body.isActive ?? true,
      },
    });
    await auditSafe({ userId: user.id, action: 'PARTNER_CREATED', entityType: 'PARTNER', entityId: item.id, details: { name: item.name } });
    return NextResponse.json({ id: item.id }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}