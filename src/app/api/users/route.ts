import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser, hashPassword } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

const userSelect = {
  id: true, name: true, email: true, isActive: true, lastLoginAt: true, createdAt: true, updatedAt: true,
  role: { select: { id: true, code: true, name: true } },
} as const;

const passwordRule = z.string().min(8, 'Password must be at least 8 characters.').max(200).regex(/[A-Za-z]/, 'Password must contain a letter.').regex(/\d/, 'Password must contain a number.');

const createSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(200),
  password: passwordRule,
  roleCode: z.enum(['ADMIN', 'WAREHOUSE_MANAGER', 'WAREHOUSE_STAFF', 'ACCOUNTANT']),
  isActive: z.boolean().optional(),
});

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const { searchParams } = new URL(request.url);
    const page = Math.max(1, Number(searchParams.get('page')) || 1);
    const requestedSize = Number(searchParams.get('pageSize')) || 25;
    const pageSize = [25, 50, 100].includes(requestedSize) ? requestedSize : Math.min(100, Math.max(1, requestedSize));
    const where = { deletedAt: null };
    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({ where, select: userSelect, orderBy: { createdAt: 'asc' }, skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    const totalPages = pageSize > 0 ? Math.ceil(total / pageSize) : 0;
    return NextResponse.json(serialize({ items: users, total, page, pageSize, totalPages }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const body = createSchema.parse(await readJson(request));
    const email = body.email.toLowerCase();
    if (await prisma.user.findUnique({ where: { email } })) throw new ApiError(409, 'A user with this email already exists.', 'DUPLICATE_EMAIL');
    const role = await prisma.role.findUnique({ where: { code: body.roleCode } });
    if (!role) throw new ApiError(500, 'Role is not configured. Run the database seed.', 'ROLE_NOT_FOUND');
    const user = await prisma.user.create({
      data: { name: body.name, email, passwordHash: await hashPassword(body.password), roleId: role.id, isActive: body.isActive ?? true },
      select: userSelect,
    });
    await auditSafe({ userId: actor.id, action: 'USER_CREATED', entityType: 'USER', entityId: user.id, details: { email, role: body.roleCode } });
    return NextResponse.json(serialize({ user }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
