import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { auditSafe } from '@/lib/audit';

const schema = z.object({ olderThanDays: z.number().int().min(30).max(3650) });

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const body = schema.parse(await readJson(request));
    const cutoff = new Date(Date.now() - body.olderThanDays * 86400000);
    const result = await prisma.auditLog.deleteMany({ where: { createdAt: { lt: cutoff } } });
    await auditSafe({ userId: user.id, action: 'AUDIT_LOGS_ARCHIVED', entityType: 'AUDIT_LOG', details: { olderThanDays: body.olderThanDays, deleted: result.count, cutoff: cutoff.toISOString() } });
    return NextResponse.json({ deleted: result.count, cutoff: cutoff.toISOString() });
  } catch (error) {
    return jsonError(error);
  }
}
