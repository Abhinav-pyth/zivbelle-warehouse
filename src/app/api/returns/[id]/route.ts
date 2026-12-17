import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError } from '@/lib/http';
import { returnInclude } from '@/lib/commerce';
import { serialize } from '@/lib/utils';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiUser(request, { permission: 'returns.read' });
    const { id } = await params;
    const ret = await prisma.return.findUnique({ where: { id }, include: returnInclude });
    if (!ret) throw new ApiError(404, 'Return not found.', 'RETURN_NOT_FOUND');
    return NextResponse.json(serialize({ return: ret }));
  } catch (error) {
    return jsonError(error);
  }
}
