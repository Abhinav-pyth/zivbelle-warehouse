import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { requireApiUser } from '@/lib/auth';
import { LEDGER_KINDS } from '@/lib/account-math';
import { assertUniqueTxn } from '@/lib/accounts-extra';
import { auditSafe } from '@/lib/audit';

const updateSchema = z.object({
  partnerId: z.string().trim().optional().nullable(),
  partnerName: z.string().trim().min(2).max(120).optional(),
  kind: z.enum(LEDGER_KINDS).optional(),
  amount: z.number().finite().positive().max(100_000_000).optional(),
  transactionId: z.string().trim().max(120).optional().nullable(),
  bankAccountId: z.string().trim().optional().nullable(),
  investedOn: z.string().trim().optional(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const body = updateSchema.parse(await readJson(request));
    await assertUniqueTxn(body.transactionId, { investmentId: id });
    const data: Record<string, unknown> = {};
    if (body.partnerId !== undefined) {
      data.partnerId = body.partnerId;
      if (body.partnerId) {
        const p = await prisma.partner.findUnique({ where: { id: body.partnerId } });
        if (!p) throw new ApiError(404, 'Partner not found.', 'NOT_FOUND');
        data.partnerName = p.name;
      }
    }
    if (body.partnerName !== undefined) data.partnerName = body.partnerName;
    if (body.kind !== undefined) data.kind = body.kind;
    if (body.amount !== undefined) data.amount = body.amount;
    if (body.transactionId !== undefined) data.transactionId = body.transactionId;
    if (body.bankAccountId !== undefined) {
      if (body.bankAccountId) {
        const bank = await prisma.bankAccount.findUnique({ where: { id: body.bankAccountId }, select: { id: true } });
        if (!bank) throw new ApiError(422, 'Select a valid bank account.', 'INVALID_BANK_ACCOUNT');
      }
      data.bankAccountId = body.bankAccountId || null;
    }
    if (body.investedOn !== undefined) {
      const date = new Date(body.investedOn);
      if (Number.isNaN(date.getTime())) throw new ApiError(422, 'Date is invalid.', 'INVALID_DATE');
      data.investedOn = date;
    }
    if (body.notes !== undefined) data.notes = body.notes;
    const item = await prisma.investment.update({ where: { id }, data });
    await auditSafe({ userId: user.id, action: 'INVESTMENT_UPDATED', entityType: 'INVESTMENT', entityId: id, details: { changes: Object.keys(data) } });
    return NextResponse.json({ id: item.id });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const existing = await prisma.investment.findUnique({ where: { id } });
    await prisma.investment.delete({ where: { id } });
    await auditSafe({ userId: user.id, action: 'INVESTMENT_DELETED', entityType: 'INVESTMENT', entityId: id, details: { snapshot: existing } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
