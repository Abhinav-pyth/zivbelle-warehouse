import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { createBackup, listBackups } from '@/lib/backup';
import { auditSafe } from '@/lib/audit';
import { getOnedriveStatus, uploadBackupToOneDrive } from '@/lib/onedrive';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    return NextResponse.json({ items: await listBackups() });
  } catch (error) {
    return jsonError(error);
  }
}

type CreateBody = { uploadToOneDrive?: boolean };

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const body = (await request.json().catch(() => ({}))) as CreateBody;
    const result = await createBackup();
    let oneDrive: { uploaded: boolean; webUrl?: string | null; error?: string } | null = null;
    if (body.uploadToOneDrive !== false && (await getOnedriveStatus()).connected) {
      try {
        const upload = await uploadBackupToOneDrive(result.fileName);
        oneDrive = { uploaded: true, webUrl: upload.webUrl };
        await auditSafe({ userId: user.id, action: 'BACKUP_ONEDRIVE_UPLOADED', entityType: 'BACKUP', entityId: result.fileName, details: { sizeBytes: upload.sizeBytes, webUrl: upload.webUrl } });
      } catch (err) {
        oneDrive = { uploaded: false, error: err instanceof Error ? err.message : 'OneDrive upload failed.' };
      }
    }
    await auditSafe({ userId: user.id, action: 'BACKUP_CREATED', entityType: 'BACKUP', entityId: result.fileName, details: { rows: result.rows, sizeBytes: result.sizeBytes, oneDrive } });
    return NextResponse.json({ ...result, oneDrive }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
