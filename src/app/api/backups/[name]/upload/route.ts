import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { auditSafe } from '@/lib/audit';
import { uploadBackupToOneDrive } from '@/lib/onedrive';

export async function POST(request: Request, { params }: { params: Promise<{ name: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const { name } = await params;
    const result = await uploadBackupToOneDrive(name);
    await auditSafe({ userId: user.id, action: 'BACKUP_ONEDRIVE_UPLOADED', entityType: 'BACKUP', entityId: result.fileName, details: { sizeBytes: result.sizeBytes, webUrl: result.webUrl } });
    return NextResponse.json({ oneDrive: result });
  } catch (error) {
    return jsonError(error);
  }
}
