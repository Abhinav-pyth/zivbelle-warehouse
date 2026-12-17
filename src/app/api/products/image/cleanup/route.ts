import { NextResponse } from 'next/server';
import { readdir, stat, unlink } from 'fs/promises';
import path from 'path';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';

const UPLOAD_DIR = path.join(process.cwd(), 'public', 'uploads', 'products');

export async function POST(request: Request) {
  try {
    await requireApiUser(request, { roles: ['ADMIN'] });
    const [products, variants] = await Promise.all([
      prisma.product.findMany({ where: { imageUrl: { not: null } }, select: { imageUrl: true } }),
      prisma.productVariant.findMany({ where: { imageUrl: { not: null } }, select: { imageUrl: true } }),
    ]);
    const used = new Set([...products, ...variants].map((row) => row.imageUrl).filter(Boolean) as string[]);

    let entries: string[] = [];
    try {
      entries = await readdir(UPLOAD_DIR);
    } catch {
      entries = [];
    }

    let deleted = 0;
    const deletedFiles: string[] = [];
    for (const entry of entries) {
      const fullPath = path.join(UPLOAD_DIR, entry);
      const info = await stat(fullPath).catch(() => null);
      if (!info?.isFile()) continue;
      const publicUrl = `/uploads/products/${entry}`;
      if (used.has(publicUrl)) continue;
      await unlink(fullPath).catch(() => undefined);
      deleted += 1;
      deletedFiles.push(entry);
    }

    return NextResponse.json({ deleted, deletedFiles });
  } catch (error) {
    return jsonError(error);
  }
}
