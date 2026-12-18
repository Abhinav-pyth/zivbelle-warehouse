import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { auditSafe } from '@/lib/audit';
import { jsonError } from '@/lib/http';

function assetIdFromUrl(url: string | null | undefined): string | null {
  if (!url || !url.startsWith('/api/files/')) return null;
  const id = url.split('/').pop();
  return id || null;
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { roles: ['ADMIN'] });
    const [products, variants, expenses] = await Promise.all([
      prisma.product.findMany({ where: { imageUrl: { not: null } }, select: { imageUrl: true } }),
      prisma.productVariant.findMany({ where: { imageUrl: { not: null } }, select: { imageUrl: true } }),
      prisma.expense.findMany({ where: { receiptUrl: { not: null } }, select: { receiptUrl: true } }),
    ]);
    const used = new Set<string>();
    for (const row of [...products, ...variants]) used.add(assetIdFromUrl(row.imageUrl)!);
    for (const row of expenses) { const id = assetIdFromUrl(row.receiptUrl); if (id) used.add(id); }
    for (const id of [...used]) if (!id) used.delete(id);

    const all = await prisma.fileAsset.findMany({ select: { id: true } });
    const toDelete = all.map((a) => a.id).filter((id) => !used.has(id));
    if (toDelete.length) {
      await prisma.fileAsset.deleteMany({ where: { id: { in: toDelete } } });
    }
    await auditSafe({ userId: user.id, action: 'FILE_ASSETS_CLEANED', entityType: 'FILE_ASSET', details: { deleted: toDelete.length } });
    return NextResponse.json({ deleted: toDelete.length, deletedFiles: toDelete });
  } catch (error) {
    return jsonError(error);
  }
}
