import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { jsonError, readJson } from '@/lib/http';
import { requireApiUser } from '@/lib/auth';
import { auditSafe } from '@/lib/audit';
import { phoneField } from '@/lib/validation';

const updateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  phone: phoneField,
  email: z.string().trim().email().max(200).optional().nullable().or(z.literal('')),
  notes: z.string().trim().max(500).optional().nullable(),
  isActive: z.boolean().optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const body = updateSchema.parse(await readJson(request));
    const item = await prisma.partner.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.phone !== undefined ? { phone: body.phone } : {}),
        ...(body.email !== undefined ? { email: body.email === '' ? null : body.email } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
      },
    });
    await auditSafe({ userId: user.id, action: 'PARTNER_UPDATED', entityType: 'PARTNER', entityId: id, details: { changes: Object.keys(body) } });
    return NextResponse.json({ id: item.id });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    await prisma.partner.delete({ where: { id } });
    await auditSafe({ userId: user.id, action: 'PARTNER_DELETED', entityType: 'PARTNER', entityId: id });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}