import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { serialize } from '@/lib/utils';
import { AuditClient } from './audit-client';

export const metadata: Metadata = { title: 'Audit Log' };
export const dynamic = 'force-dynamic';

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ q?: string; from?: string; to?: string }> }) {
  const user = await requirePageUser('audit.read');
  const sp = await searchParams;
  const q = (sp.q ?? '').trim();
  const from = (sp.from ?? '').trim();
  const to = (sp.to ?? '').trim();
  const where: Record<string, unknown> = {};
  if (from || to) {
    const createdAt: Record<string, Date> = {};
    if (from) createdAt.gte = new Date(from);
    if (to) createdAt.lte = new Date(`${to}T23:59:59`);
    where.createdAt = createdAt;
  }
  if (q) {
    where.OR = [
      { action: { contains: q, mode: 'insensitive' } },
      { entityType: { contains: q, mode: 'insensitive' } },
      { entityId: { contains: q, mode: 'insensitive' } },
      { user: { name: { contains: q, mode: 'insensitive' } } },
      { user: { email: { contains: q, mode: 'insensitive' } } },
    ];
  }
  const logs = await prisma.auditLog.findMany({
    where: Object.keys(where).length ? (where as never) : undefined,
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: { user: { select: { name: true, email: true } } },
  });
  return (
    <AuditClient
      initialQuery={q}
      initialFrom={from}
      initialTo={to}
      canRestore={user.role === 'ADMIN'}
      logs={serialize(logs.map((l) => ({
        id: l.id, createdAt: l.createdAt, action: l.action, entityType: l.entityType, entityId: l.entityId, details: l.details,
        user: l.user ? { name: l.user.name, email: l.user.email } : null,
      })))}
    />
  );
}
