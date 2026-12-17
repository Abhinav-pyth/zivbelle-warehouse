import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { jsonError } from '@/lib/http';
import { requireApiUser } from '@/lib/auth';
import { auditSafe } from '@/lib/audit';

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const existing = await prisma.bankTransfer.findUnique({ where: { id } });
    await prisma.bankTransfer.delete({ where: { id } });
    await auditSafe({ userId: user.id, action: 'BANK_TRANSFER_DELETED', entityType: 'BANK_TRANSFER', entityId: id, details: { snapshot: existing } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
