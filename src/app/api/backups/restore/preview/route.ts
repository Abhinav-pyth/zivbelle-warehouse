import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { previewBackup } from '@/lib/backup';

const schema = z.object({ content: z.string().min(2).max(200_000_000) });

export async function POST(request: Request) {
  try {
    await requireApiUser(request, { permission: 'users.manage', roles: ['ADMIN'] });
    const body = schema.parse(await readJson(request));
    const preview = previewBackup(body.content);
    return NextResponse.json(preview);
  } catch (error) {
    return jsonError(error);
  }
}
