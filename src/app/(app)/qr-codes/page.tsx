import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { serialize } from '@/lib/utils';
import { getCompanyInfo } from '@/lib/app-config-server';
import { QrCodeStudio } from './qr-code-studio';

export const metadata: Metadata = { title: 'QR Code Studio' };
export const dynamic = 'force-dynamic';

export default async function QrCodesPage() {
  await requirePageUser('qr.manage');
  const [items, total, active, company] = await Promise.all([
    prisma.qrCode.findMany({ orderBy: { createdAt: 'desc' }, take: 50, include: { createdBy: { select: { name: true, email: true } } } }),
    prisma.qrCode.count(),
    prisma.qrCode.count({ where: { isActive: true } }),
    getCompanyInfo(),
  ]);
  return <QrCodeStudio initialItems={serialize(items)} initialTotal={total} initialActive={active} company={company} />;
}
