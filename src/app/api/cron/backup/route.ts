import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { ApiError, jsonError } from '@/lib/http';
import { createBackup } from '@/lib/backup';
import { auditSafe } from '@/lib/audit';
import { getOnedriveStatus, uploadBackupToOneDrive } from '@/lib/onedrive';
import { s3Configured, uploadBackupToS3 } from '@/lib/s3-storage';
import { getAppConfig } from '@/lib/app-config-server';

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

    const config = await getAppConfig();
    const result = await createBackup();
    const remote: Record<string, { uploaded: boolean; verified?: boolean; webUrl?: string | null; url?: string; error?: string }> = {};
    if (config.options.backupAutoUpload) {
      if ((await getOnedriveStatus()).connected) {
        try {
          const upload = await uploadBackupToOneDrive(result.fileName);
          remote.oneDrive = { uploaded: true, verified: upload.verified, webUrl: upload.webUrl };
          await auditSafe({ userId: user.id, action: 'BACKUP_ONEDRIVE_UPLOADED', entityType: 'BACKUP', entityId: result.fileName, details: { sizeBytes: upload.sizeBytes, webUrl: upload.webUrl, verified: upload.verified, scheduled: true } });
        } catch (err) {
          remote.oneDrive = { uploaded: false, error: err instanceof Error ? err.message : 'OneDrive upload failed.' };
        }
      }
      if (s3Configured()) {
        try {
          const upload = await uploadBackupToS3(result.fileName);
          remote.s3 = { uploaded: true, verified: true, url: upload.url };
        } catch (err) {
          remote.s3 = { uploaded: false, error: err instanceof Error ? err.message : 'S3 upload failed.' };
        }
      }
    }
    await auditSafe({ userId: user.id, action: 'BACKUP_CREATED', entityType: 'BACKUP', entityId: result.fileName, details: { rows: result.rows, sizeBytes: result.sizeBytes, remote, scheduled: true } });
    return NextResponse.json({ ...result, remote, scheduled: true });
  } catch (error) {
    return jsonError(error);
  }
}

export async function GET(request: Request) { return run(request); }
export async function POST(request: Request) { return run(request); }
