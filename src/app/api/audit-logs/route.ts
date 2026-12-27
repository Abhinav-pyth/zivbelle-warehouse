import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError, parseSearchParams } from '@/lib/http';
import { serialize } from '@/lib/utils';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'audit.read', roles: ['ADMIN'] });
    const q = parseSearchParams(request.url);
    const search = q.get('search').trim();
    const from = q.get('from').trim();
    const to = q.get('to').trim();
    const page = Math.max(1, Number(q.get('page') || 1));
    const pageSize = Math.min(500, Math.max(1, Number(q.get('pageSize') || q.get('limit') || 100)));
    const createdAt: Prisma.DateTimeFilter = {};
    if (from) createdAt.gte = new Date(from);
    if (to) createdAt.lte = new Date(`${to}T23:59:59`);
    const where: Prisma.AuditLogWhereInput = {
      ...(Object.keys(createdAt).length ? { createdAt } : {}),
      ...(search
      ? {
          OR: [
            { action: { contains: search, mode: 'insensitive' } },
            { entityType: { contains: search, mode: 'insensitive' } },
            { entityId: { contains: search, mode: 'insensitive' } },
            { user: { name: { contains: search, mode: 'insensitive' } } },
            { user: { email: { contains: search, mode: 'insensitive' } } },
          ],
        } : {}),
    };
    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize,
        include: { user: { select: { name: true, email: true, role: { select: { code: true } } } } },
      }),
      prisma.auditLog.count({ where }),
    ]);
    return NextResponse.json(serialize({ items: logs, total, page, pageSize, totalPages: Math.ceil(total / pageSize) }));
  } catch (error) {
    return jsonError(error);
  }
}
