import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { serialize } from '@/lib/utils';
import { getCompanyInfo } from '@/lib/app-config-server';
import { QrCodeStudio } from './qr-code-studio';

export const metadata: Metadata = { title: 'QR Code Studio' };
export const dynamic = 'force-dynamic';

export default async function QrCodesPage() {
  const user = await requirePageUser('qr.manage');
  const ownershipWhere = user.role === 'ADMIN' ? {} : { OR: [{ createdById: user.id }, { isShared: true }] };
  const [items, total, active, company] = await Promise.all([
    prisma.qrCode.findMany({ where: ownershipWhere, orderBy: { createdAt: 'desc' }, take: 50, include: { createdBy: { select: { name: true, email: true } } } }),
    prisma.qrCode.count({ where: ownershipWhere }),
    prisma.qrCode.count({ where: { isActive: true, ...ownershipWhere } }),
    getCompanyInfo(),
  ]);
  return <QrCodeStudio initialItems={serialize(items)} initialTotal={total} initialActive={active} company={company} />;
}
