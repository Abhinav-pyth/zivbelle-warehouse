import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { ApiError, jsonError } from '@/lib/http';
import { calculateReorderPlan } from '@/lib/reorder';
import { auditSafe } from '@/lib/audit';

export const maxDuration = 120;

async function run(request: Request) {
  try {
    const secret = process.env.CRON_SECRET?.trim();
    const authorization = request.headers.get('authorization')?.trim() ?? '';
    if (!secret || authorization !== `Bearer ${secret}`) {
      throw new ApiError(401, 'A valid cron secret is required.', 'UNAUTHORIZED');
    }

    const user = await prisma.user.findFirst({
      where: { isActive: true, deletedAt: null, role: { code: 'ADMIN' } },
      include: { role: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!user) throw new ApiError(503, 'No active administrator is available for the reorder summary.', 'NO_ADMIN_USER');

    const plan = await calculateReorderPlan({ periodDays: 30 });
    const required = plan.items.filter((item) => item.needsReorder);
    const critical = required.filter((item) => item.priority === 'critical');
    const high = required.filter((item) => item.priority === 'high');
    const lowConfidence = required.filter((item) => item.confidence === 'low');
    const estimatedTotal = required.reduce((sum, item) => sum + item.estimatedTotal, 0);

    await auditSafe({
      userId: user.id,
      action: 'REORDER_SUMMARY_GENERATED',
      entityType: 'REORDER_PLANNER',
      entityId: null,
      details: {
        periodDays: plan.periodDays,
        skusRequiringPurchase: required.length,
        critical: critical.length,
        high: high.length,
        lowConfidence: lowConfidence.length,
        estimatedTotal,
        scheduled: true,
      },
    });

    return NextResponse.json({
      periodDays: plan.periodDays,
      generatedAt: plan.generatedAt,
      skusRequiringPurchase: required.length,
      critical: critical.length,
      high: high.length,
      lowConfidence: lowConfidence.length,
      estimatedTotal,
      scheduled: true,
    });
  } catch (error) {
    return jsonError(error);
  }
}

export async function GET(request: Request) { return run(request); }
export async function POST(request: Request) { return run(request); }
