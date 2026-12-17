import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { restoreBackup } from '@/lib/backup';
import { auditSafe } from '@/lib/audit';

const schema = z.object({ content: z.string().min(2).max(200_000_000) });

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const body = schema.parse(await readJson(request));
    const result = await restoreBackup(body.content);
    await auditSafe({ userId: user.id, action: 'BACKUP_RESTORED', entityType: 'BACKUP', details: result });
    return NextResponse.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
