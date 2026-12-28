import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { ApiError, jsonError } from '@/lib/http';
import { auditSafe } from '@/lib/audit';
import { migrateCompanyDocumentsToR2 } from '@/lib/company-documents';

export const maxDuration = 300;

async function run(request: Request) {
  try {
    const secret = process.env.CRON_SECRET?.trim();
    const authorization = request.headers.get('authorization')?.trim() ?? '';
    if (!secret || authorization !== `Bearer ${secret}`) {
      throw new ApiError(401, 'A valid cron secret is required.', 'UNAUTHORIZED');
    }
    const url = new URL(request.url);
    const apply = url.searchParams.get('apply') === '1' || url.searchParams.get('apply') === 'true';
    const result = await migrateCompanyDocumentsToR2({ apply });
    if (apply && result.moved > 0) {
      const admin = await prisma.user.findFirst({
        where: { isActive: true, deletedAt: null, role: { code: 'ADMIN' } },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      if (admin) {
        await auditSafe({
          userId: admin.id,
          action: 'COMPANY_DOCUMENTS_MIGRATED_TO_R2',
          entityType: 'COMPANY_DOCUMENT',
          details: { moved: result.moved, total: result.total, failed: result.failed.length },
        });
      }
    }
    return NextResponse.json({ ...result, apply });
  } catch (error) {
    return jsonError(error);
  }
}

export async function GET(request: Request) { return run(request); }
export async function POST(request: Request) { return run(request); }
