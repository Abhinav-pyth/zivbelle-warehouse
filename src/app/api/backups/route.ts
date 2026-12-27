import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { createBackup, listBackups } from '@/lib/backup';
import { auditSafe } from '@/lib/audit';
import { recordBackupJob, recordError } from '@/lib/monitoring';
import { getGoogleDriveStatus, uploadBackupToGoogleDrive } from '@/lib/google-drive';
import { s3Configured, uploadBackupToS3 } from '@/lib/s3-storage';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    return NextResponse.json({ items: await listBackups() });
  } catch (error) {
    return jsonError(error);
  }
}

type CreateBody = { uploadToGoogleDrive?: boolean };

export async function POST(request: Request) {
  const startedAt = Date.now();
  try {
    const user = await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const body = (await request.json().catch(() => ({}))) as CreateBody;
    const result = await createBackup();
    recordBackupJob('success', { fileName: result.fileName, rows: result.rows, storage: result.storage }, Date.now() - startedAt);
    const remote: Record<string, { uploaded: boolean; verified?: boolean; webUrl?: string | null; url?: string; error?: string }> = {};
    if (body.uploadToGoogleDrive !== false && (await getGoogleDriveStatus()).connected) {
      try {
        const upload = await uploadBackupToGoogleDrive(result.fileName);
        remote.googleDrive = { uploaded: true, verified: upload.verified, webUrl: upload.webUrl };
        await auditSafe({ userId: user.id, action: 'BACKUP_GOOGLE_DRIVE_UPLOADED', entityType: 'BACKUP', entityId: result.fileName, details: { sizeBytes: upload.sizeBytes, webUrl: upload.webUrl, verified: upload.verified } });
      } catch (err) {
        remote.googleDrive = { uploaded: false, error: err instanceof Error ? err.message : 'Google Drive upload failed.' };
      }
    }
    if (s3Configured()) {
      try {
        const upload = await uploadBackupToS3(result.fileName);
        remote.s3 = { uploaded: true, verified: true, url: upload.url };
        await auditSafe({ userId: user.id, action: 'BACKUP_S3_UPLOADED', entityType: 'BACKUP', entityId: result.fileName, details: { sizeBytes: upload.sizeBytes, url: upload.url } });
      } catch (err) {
        remote.s3 = { uploaded: false, error: err instanceof Error ? err.message : 'S3 upload failed.' };
      }
    }
    await auditSafe({ userId: user.id, action: 'BACKUP_CREATED', entityType: 'BACKUP', entityId: result.fileName, details: { rows: result.rows, sizeBytes: result.sizeBytes, remote, storage: result.storage } });
    return NextResponse.json({ ...result, remote }, { status: 201 });
  } catch (error) {
    recordBackupJob('error', { error: error instanceof Error ? error.message : String(error) }, Date.now() - startedAt);
    recordError(error, { source: 'backup' });
    return jsonError(error);
  }
}
