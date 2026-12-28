import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { ApiError, jsonError } from '@/lib/http';
import { createBackup, pruneBackups } from '@/lib/backup';
import { auditSafe } from '@/lib/audit';
import { getGoogleDriveStatus, uploadBackupToGoogleDrive } from '@/lib/google-drive';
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
      if ((await getGoogleDriveStatus()).connected) {
        try {
          const upload = await uploadBackupToGoogleDrive(result.fileName);
          remote.googleDrive = { uploaded: true, verified: upload.verified, webUrl: upload.webUrl };
          await auditSafe({ userId: user.id, action: 'BACKUP_GOOGLE_DRIVE_UPLOADED', entityType: 'BACKUP', entityId: result.fileName, details: { sizeBytes: upload.sizeBytes, webUrl: upload.webUrl, verified: upload.verified, scheduled: true } });
        } catch (err) {
          remote.googleDrive = { uploaded: false, error: err instanceof Error ? err.message : 'Google Drive upload failed.' };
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
    const keepCount = Number(process.env.BACKUP_KEEP_COUNT ?? '30');
    let pruned: { deleted: number; kept: number } = { deleted: 0, kept: 0 };
    try {
      pruned = await pruneBackups(Number.isFinite(keepCount) && keepCount > 0 ? keepCount : 30);
    } catch (err) {
      console.warn('[cron/backup] prune failed:', err instanceof Error ? err.message : String(err));
    }
    await auditSafe({ userId: user.id, action: 'BACKUP_CREATED', entityType: 'BACKUP', entityId: result.fileName, details: { rows: result.rows, sizeBytes: result.sizeBytes, remote, pruned, scheduled: true } });
    return NextResponse.json({ ...result, remote, pruned, scheduled: true });
  } catch (error) {
    return jsonError(error);
  }
}

export async function GET(request: Request) { return run(request); }
export async function POST(request: Request) { return run(request); }
