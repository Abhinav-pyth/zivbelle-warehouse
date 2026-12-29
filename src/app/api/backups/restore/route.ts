import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { ApiError } from '@/lib/http';
import { restoreBackup, createBackup, validateBackupPayload, verifyBackupChecksum, previewBackup, readBackupFile } from '@/lib/backup';
import { auditSafe } from '@/lib/audit';

const schema = z.object({
  content: z.string().min(2).max(200_000_000),
  confirm: z.literal(true),
  confirmText: z.literal('RESTORE'),
  preRestoreBackup: z.boolean().optional().default(true),
  preRestoreBackupName: z.string().optional(),
  productionAuthorization: z.string().optional(),
});

function isProductionEnvironment(): boolean {
  return process.env.VERCEL === '1' || process.env.NODE_ENV === 'production';
}

export async function POST(request: Request) {
  let user: Awaited<ReturnType<typeof requireApiUser>> | null = null;
  try {
    user = await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });

    const body = schema.parse(await readJson(request));

    // Verify backup integrity before any changes.
    let payload: unknown;
    try {
      payload = JSON.parse(body.content);
    } catch {
      throw new ApiError(422, 'The backup file is not valid JSON.', 'INVALID_BACKUP');
    }
    validateBackupPayload(payload);
    if (!verifyBackupChecksum(body.content)) {
      throw new ApiError(422, 'Backup checksum verification failed. Restore aborted.', 'CHECKSUM_MISMATCH');
    }

    // Production guard.
    if (isProductionEnvironment()) {
      const allowed = process.env.PRODUCTION_RESTORE_AUTHORIZED === 'true';
      const secret = process.env.PRODUCTION_RESTORE_SECRET?.trim();
      if (!allowed || !secret || body.productionAuthorization !== secret) {
        throw new ApiError(403, 'Production restoration is blocked. Set PRODUCTION_RESTORE_AUTHORIZED and provide the production restore secret.', 'PRODUCTION_RESTORE_BLOCKED');
      }
    }

    const preview = previewBackup(body.content);

    // Pre-restore backup (recent verified snapshot of current state).
    let preRestoreBackupName: string | null = body.preRestoreBackupName ?? null;
    let preRestoreChecksum: string | null = null;
    if (body.preRestoreBackup) {
      const pre = await createBackup();
      preRestoreBackupName = pre.fileName;
      preRestoreChecksum = pre.checksum;
    }
    if (!preRestoreBackupName) {
      throw new ApiError(422, 'A verified pre-restore backup is required.', 'PRE_RESTORE_REQUIRED');
    }
    // Always verify the pre-restore backup before any destructive change, even when a name is supplied.
    const raw = await readBackupFile(preRestoreBackupName);
    if (!verifyBackupChecksum(raw)) {
      throw new ApiError(422, 'Pre-restore backup verification failed. Restore aborted.', 'PRE_RESTORE_VERIFY_FAILED');
    }
    if (!preRestoreChecksum) {
      try {
        preRestoreChecksum = (JSON.parse(raw) as { checksum?: string }).checksum ?? null;
      } catch {
        throw new ApiError(422, 'Pre-restore backup is not valid JSON. Restore aborted.', 'PRE_RESTORE_VERIFY_FAILED');
      }
    }

    await auditSafe({
      userId: user.id,
      action: 'BACKUP_RESTORE_STARTED',
      entityType: 'BACKUP',
      details: {
        backupCreatedAt: preview.createdAt,
        backupChecksum: preview.checksum,
        backupAppVersion: preview.appVersion,
        backupTotalRows: preview.totalRows,
        preRestoreBackupName,
        preRestoreChecksum,
        production: isProductionEnvironment(),
      },
    });

    const result = await restoreBackup(body.content);

    await auditSafe({
      userId: user.id,
      action: 'BACKUP_RESTORED',
      entityType: 'BACKUP',
      details: { ...result, preRestoreBackupName, preRestoreChecksum, backupCreatedAt: preview.createdAt },
    });

    return NextResponse.json({ ...result, preRestoreBackupName, preview });
  } catch (error) {
    if (user) {
      await auditSafe({ userId: user.id, action: 'BACKUP_RESTORE_FAILED', entityType: 'BACKUP', details: { error: error instanceof Error ? error.message : String(error) } }).catch(() => undefined);
    }
    return jsonError(error);
  }
}
