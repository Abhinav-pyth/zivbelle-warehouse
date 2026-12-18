import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { jsonError, readJson } from '@/lib/http';
import { requireApiUser } from '@/lib/auth';
import { auditSafe } from '@/lib/audit';

const updateSchema = z.object({
  accountHolder: z.string().trim().min(2).max(200).optional(),
  bankName: z.string().trim().min(2).max(120).optional(),
  branch: z.string().trim().max(120).optional().nullable(),
  accountNumber: z.string().trim().min(4).max(40).optional(),
  ifsc: z.string().trim().min(4).max(20).optional(),
  accountType: z.string().trim().max(40).optional().nullable(),
  upiId: z.string().trim().max(120).optional().nullable(),
  openingBalance: z.number().finite().min(-100_000_000).max(100_000_000).optional(),
  notes: z.string().trim().max(500).optional().nullable(),
  isPrimary: z.boolean().optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const body = updateSchema.parse(await readJson(request));
    const item = await prisma.bankAccount.update({
      where: { id },
      data: {
        ...(body.accountHolder !== undefined ? { accountHolder: body.accountHolder } : {}),
        ...(body.bankName !== undefined ? { bankName: body.bankName } : {}),
        ...(body.branch !== undefined ? { branch: body.branch } : {}),
        ...(body.accountNumber !== undefined ? { accountNumber: body.accountNumber } : {}),
        ...(body.ifsc !== undefined ? { ifsc: body.ifsc } : {}),
        ...(body.accountType !== undefined ? { accountType: body.accountType ?? 'Current' } : {}),
        ...(body.upiId !== undefined ? { upiId: body.upiId } : {}),
        ...(body.openingBalance !== undefined ? { openingBalance: body.openingBalance } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
        ...(body.isPrimary !== undefined ? { isPrimary: body.isPrimary } : {}),
      },
    });
    await auditSafe({ userId: user.id, action: 'BANK_ACCOUNT_UPDATED', entityType: 'BANK_ACCOUNT', entityId: id, details: { changes: Object.keys(body) } });
    return NextResponse.json({ id: item.id });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    await prisma.bankAccount.delete({ where: { id } });
    await auditSafe({ userId: user.id, action: 'BANK_ACCOUNT_DELETED', entityType: 'BANK_ACCOUNT', entityId: id });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}