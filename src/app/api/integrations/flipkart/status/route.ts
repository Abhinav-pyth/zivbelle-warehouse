import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { flipkartConfigured, getFlipkartSyncState } from '@/lib/flipkart';

/** Flipkart sync health: configuration, last run and recent sync errors. */
export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'integrations.manage' });
    const [config, state, logs] = await Promise.all([
      prisma.integrationConfig.findUnique({ where: { key: 'flipkart' } }),
      getFlipkartSyncState(),
      prisma.auditLog.findMany({
        where: { OR: [{ action: { contains: 'FLIPKART' } }, { entityType: 'FLIPKART' }] },
        orderBy: { createdAt: 'desc' },
        take: 15,
        select: { id: true, action: true, details: true, createdAt: true },
      }),
    ]);
    return NextResponse.json({
      configured: flipkartConfigured(),
      enabled: config?.isEnabled ?? false,
      lastSyncAt: state.lastSyncAt,
      lastSyncSummary: state.lastSyncSummary,
      recent: logs.map((l) => ({ id: l.id, action: l.action, details: l.details, createdAt: l.createdAt.toISOString() })),
    });
  } catch (error) {
    return jsonError(error);
  }
}
