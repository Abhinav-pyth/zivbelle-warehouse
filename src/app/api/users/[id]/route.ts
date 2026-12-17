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

const passwordRule = z.string().min(8).max(200).regex(/[A-Za-z]/).regex(/\d/);
const updateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  email: z.string().trim().email().max(200).optional(),
  password: z.union([passwordRule, z.literal('')]).optional(),
  roleCode: z.enum(['ADMIN', 'WAREHOUSE_MANAGER', 'WAREHOUSE_STAFF', 'ACCOUNTANT']).optional(),
  isActive: z.boolean().optional(),
});

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const { id } = await params;
    const body = updateSchema.parse(await readJson(request));
    const target = await prisma.user.findFirst({ where: { id, deletedAt: null }, include: { role: true } });
    if (!target) throw new ApiError(404, 'User not found.', 'USER_NOT_FOUND');
    if (id === actor.id) {
      if (body.isActive === false) throw new ApiError(422, 'You cannot deactivate your own account.', 'SELF_LOCKOUT');
      if (body.roleCode && body.roleCode !== 'ADMIN') throw new ApiError(422, 'You cannot remove your own administrator role.', 'SELF_LOCKOUT');
    }
    const data: Record<string, unknown> = {};
    if (body.name !== undefined) data.name = body.name;
    if (body.email !== undefined) {
      const email = body.email.toLowerCase();
      const dup = await prisma.user.findFirst({ where: { email, NOT: { id } } });
      if (dup) throw new ApiError(409, 'A user with this email already exists.', 'DUPLICATE_EMAIL');
      data.email = email;
    }
    if (body.roleCode !== undefined) {
      const role = await prisma.role.findUnique({ where: { code: body.roleCode } });
      if (!role) throw new ApiError(500, 'Role is not configured. Run the database seed.', 'ROLE_NOT_FOUND');
      data.roleId = role.id;
    }
    if (body.isActive !== undefined) data.isActive = body.isActive;
    const passwordChanged = Boolean(body.password);
    if (body.password) data.passwordHash = await hashPassword(body.password);
    const user = await prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({ where: { id }, data, select: userSelect });
      if (passwordChanged || body.isActive === false) {
        await tx.session.deleteMany({ where: { userId: id } });
      }
      return updated;
    });
    await auditSafe({
      userId: actor.id, action: 'USER_UPDATED', entityType: 'USER', entityId: id,
      details: { fields: Object.keys(body), ...(body.roleCode ? { roleCode: body.roleCode } : {}), passwordChanged },
    });
    return NextResponse.json(serialize({ user }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const { id } = await params;
    if (id === actor.id) throw new ApiError(422, 'You cannot deactivate your own account.', 'SELF_LOCKOUT');
    const target = await prisma.user.findFirst({ where: { id, deletedAt: null } });
    if (!target) throw new ApiError(404, 'User not found.', 'USER_NOT_FOUND');
    await prisma.$transaction([
      prisma.user.update({ where: { id }, data: { isActive: false, deletedAt: new Date() } }),
      prisma.session.deleteMany({ where: { userId: id } }),
    ]);
    await auditSafe({ userId: actor.id, action: 'USER_DEACTIVATED', entityType: 'USER', entityId: id, details: { email: target.email } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
