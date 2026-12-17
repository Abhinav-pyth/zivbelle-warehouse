import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { ApiError, jsonError } from '@/lib/http';
import { createBackup } from '@/lib/backup';
import { auditSafe } from '@/lib/audit';
import { getOnedriveStatus, uploadBackupToOneDrive } from '@/lib/onedrive';
import { getAppConfig } from '@/lib/app-config-server';
import type { SessionUser } from '@/lib/auth';

export const maxDuration = 300;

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
    if (!user) throw new ApiError(503, 'No active administrator is available for scheduled backup.', 'NO_ADMIN_USER');

    const sessionUser: SessionUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role.code,
      roleName: user.role.name,
    };

    const config = await getAppConfig();
    const result = await createBackup();
    let oneDrive: { uploaded: boolean; webUrl?: string | null; error?: string } | null = null;
    if (config.options.backupAutoUpload && (await getOnedriveStatus()).connected) {
      try {
        const upload = await uploadBackupToOneDrive(result.fileName);
        oneDrive = { uploaded: true, webUrl: upload.webUrl };
        await auditSafe({ userId: user.id, action: 'BACKUP_ONEDRIVE_UPLOADED', entityType: 'BACKUP', entityId: result.fileName, details: { sizeBytes: upload.sizeBytes, webUrl: upload.webUrl, scheduled: true } });
      } catch (err) {
        oneDrive = { uploaded: false, error: err instanceof Error ? err.message : 'OneDrive upload failed.' };
      }
    }
    await auditSafe({ userId: user.id, action: 'BACKUP_CREATED', entityType: 'BACKUP', entityId: result.fileName, details: { rows: result.rows, sizeBytes: result.sizeBytes, oneDrive, scheduled: true } });
    return NextResponse.json({ ...result, oneDrive, scheduled: true });
  } catch (error) {
    return jsonError(error);
  }
}

export async function GET(request: Request) { return run(request); }
export async function POST(request: Request) { return run(request); }
