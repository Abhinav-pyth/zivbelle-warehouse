import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { buildPayload, normalizeQrInput } from '@/lib/qr';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const user = await requireApiUser(request, { permission: 'qr.manage' });
  const url = new URL(request.url);
  const search = (url.searchParams.get('search') ?? '').trim();
  const type = url.searchParams.get('type') ?? '';
  const category = url.searchParams.get('category') ?? '';
  const status = url.searchParams.get('status') ?? 'all';
  const visibility = url.searchParams.get('visibility') ?? 'all';
  const approval = url.searchParams.get('approval') ?? 'all';
  const page = Math.max(1, Number(url.searchParams.get('page') || '1'));
  const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') || '20')));

  const conditions: Record<string, unknown>[] = [];
  if (search) {
    conditions.push({
      OR: [
        { title: { contains: search, mode: 'insensitive' } },
        { category: { contains: search, mode: 'insensitive' } },
        { payload: { contains: search, mode: 'insensitive' } },
      ],
    });
  }
  if (type && type !== 'all') conditions.push({ type });
  if (category && category !== 'all') conditions.push({ category });
  if (status === 'active') conditions.push({ isActive: true });
  if (status === 'archived') conditions.push({ isActive: false });
  if (visibility === 'mine') conditions.push({ createdById: user.id });
  if (visibility === 'shared') conditions.push({ isShared: true });
  if (approval !== 'all') conditions.push({ approvalStatus: approval });
  if (user.role !== 'ADMIN') {
    conditions.push({ OR: [{ createdById: user.id }, { isShared: true }] });
  }
  const where = conditions.length ? { AND: conditions } : {};
  const activeWhere = user.role === 'ADMIN'
    ? { isActive: true }
    : { isActive: true, OR: [{ createdById: user.id }, { isShared: true }] };

  const [total, active, items] = await Promise.all([
    prisma.qrCode.count({ where }),
    prisma.qrCode.count({ where: activeWhere }),
    prisma.qrCode.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { createdBy: { select: { name: true, email: true } } },
    }),
  ]);

  const ownershipWhere = user.role === 'ADMIN' ? {} : { OR: [{ createdById: user.id }, { isShared: true }] };
  const categoryRows = await prisma.qrCode.findMany({
    where: ownershipWhere,
    distinct: ['category'],
    select: { category: true },
  });
  const categories = categoryRows.map((row) => row.category).filter((value): value is string => Boolean(value)).sort();
  return NextResponse.json({ total, active, page, pageSize, items, categories });
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'qr.manage' });
    const body = await request.json().catch(() => ({}));
    const input = normalizeQrInput(body);
    const originalPayload = buildPayload(input);
    const trackingCode = input.isTracked ? crypto.randomUUID().replace(/-/g, '') : null;
    const finalPayload = input.isTracked ? `${new URL(request.url).origin}/api/qr/track/${trackingCode}` : originalPayload;

    const destinationUrl = input.isTracked ? originalPayload : null;

    const record = await prisma.qrCode.create({
      data: {
        title: input.title,
        type: input.type,
        category: input.category ?? null,
        payload: finalPayload,
        description: input.description ?? null,
        destinationUrl,
        foregroundColor: input.foregroundColor,
        backgroundColor: input.backgroundColor,
        errorCorrectionLevel: input.errorCorrectionLevel,
        size: input.size,
        logoEnabled: input.logoEnabled,
        isActive: true,
        isTracked: input.isTracked,
        isShared: Boolean(body.isShared),
        approvalStatus: user.role === 'ADMIN' ? 'APPROVED' : 'PENDING',
        variantBUrl: typeof body.variantBUrl === 'string' && body.variantBUrl ? body.variantBUrl : null,
        variantBWeight: Number(body.variantBWeight) || 0,
        language: typeof body.language === 'string' && body.language ? body.language : 'en',
        trackingCode,
        createdById: user.id,
      },
    });

    return NextResponse.json({ item: record, payload: finalPayload, destinationUrl }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
