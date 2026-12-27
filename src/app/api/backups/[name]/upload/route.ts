import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { auditSafe } from '@/lib/audit';
import { uploadBackupToGoogleDrive } from '@/lib/google-drive';

export async function POST(request: Request, { params }: { params: Promise<{ name: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const { name } = await params;
    const result = await uploadBackupToGoogleDrive(name);
    await auditSafe({ userId: user.id, action: 'BACKUP_GOOGLE_DRIVE_UPLOADED', entityType: 'BACKUP', entityId: result.fileName, details: { sizeBytes: result.sizeBytes, webUrl: result.webUrl } });
    return NextResponse.json({ googleDrive: result });
  } catch (error) {
    return jsonError(error);
  }
}