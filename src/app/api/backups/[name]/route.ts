import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { readBackupFile } from '@/lib/backup';

export async function GET(request: Request, { params }: { params: Promise<{ name: string }> }) {
  try {
    await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const { name } = await params;
    const content = await readBackupFile(name);
    return new Response(content, {
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="${name}"`,
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
